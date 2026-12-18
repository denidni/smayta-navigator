import { getSelectedCountry, storageNamespace } from '../utils/smayta-country-profile';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import { createMMKV, type MMKV } from 'react-native-mmkv';
import * as Keychain from 'react-native-keychain';
import Config from 'react-native-config';

type StorageValue = string | number | boolean | object | null | undefined;
type StorageSetter<T> = (value: T | ((current: T | undefined) => T | undefined) | undefined) => void;
type RawValue = boolean | string | number | ArrayBuffer;
type KeyValueStore = Pick<MMKV, 'contains' | 'getString' | 'getNumber' | 'getBoolean' | 'set' | 'remove' | 'clearAll'>;

const namespace = storageNamespace(getSelectedCountry());
const nativeStorage = createMMKV(namespace ? { id: namespace } : undefined);
const parsedValueCache = new Map<string, { rawValue: string; value: StorageValue }>();

/**
 * SmaytaGo: el token del conductor y su ficha (que lleva el token) no van en el
 * almacén del país, que se guarda sin cifrar en el teléfono. Van en un almacén
 * aparte del mismo país (`<namespace>.seguro`), cifrado con AES-256 y una clave
 * al azar guardada en el llavero del sistema (Keychain en iOS, Keystore en
 * Android) con `react-native-keychain`. La cuenta Smayta no pasa por aquí: ya
 * tiene su propia sesión en el llavero (`smayta-secure-session`).
 *
 * Mientras se abre el llavero (al arrancar, `prepareSecureStorage` en
 * CountryEntry) la sesión solo vive en memoria: nunca se escribe sin cifrar.
 */
export const SECRET_KEYS: ReadonlySet<string> = new Set(['_driver_token', 'driver']);
/** Lo que versiones anteriores dejaron en claro y nadie lee ya (se borra al arrancar). */
const ORPHAN_KEYS = ['_driver_token', 'driver', '_smayta_token'];
const KEY_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const KEY_LENGTH = 32;

export const secureStorageId = (ns: string = namespace) => `${ns}.seguro`;
export const secureKeychainService = (ns: string = namespace, appId: string = String((Config as Record<string, unknown>)?.APP_IDENTIFIER ?? 'smaytago')) =>
    `${appId}.conductor.${ns}`;

/** Almacén en memoria para la sesión mientras no hay clave del llavero (o si el llavero falla). */
class MemoryStore implements KeyValueStore {
    readonly values = new Map<string, RawValue>();
    contains(key: string) {
        return this.values.has(key);
    }
    getString(key: string) {
        const value = this.values.get(key);
        return typeof value === 'string' ? value : undefined;
    }
    getNumber(key: string) {
        const value = this.values.get(key);
        return typeof value === 'number' ? value : undefined;
    }
    getBoolean(key: string) {
        const value = this.values.get(key);
        return typeof value === 'boolean' ? value : undefined;
    }
    set(key: string, value: RawValue) {
        this.values.set(key, value);
    }
    remove(key: string) {
        return this.values.delete(key);
    }
    clearAll() {
        this.values.clear();
    }
}

const memoryStore = new MemoryStore();
let secureStore: KeyValueStore = memoryStore;
let secureReady = false;
let preparing: Promise<void> | null = null;
const readyListeners = new Set<() => void>();
const secretListeners = new Set<(key: string) => void>();
const isSecret = (key: string) => SECRET_KEYS.has(key);
const storeFor = (key: string): KeyValueStore => (isSecret(key) ? secureStore : nativeStorage);
const notifySecret = (key: string) => secretListeners.forEach((listener) => listener(key));

export function createEncryptionKey(random: (bytes: Uint8Array) => Uint8Array = (bytes) => globalThis.crypto.getRandomValues(bytes)): string {
    const bytes = random(new Uint8Array(KEY_LENGTH));
    let key = '';
    for (let i = 0; i < KEY_LENGTH; i++) key += KEY_ALPHABET[bytes[i] & 63];
    return key;
}

async function loadOrCreateEncryptionKey(service: string): Promise<string> {
    const saved = await Keychain.getGenericPassword({ service });
    if (saved && typeof saved.password === 'string' && saved.password.length === KEY_LENGTH) {
        return saved.password;
    }
    const key = createEncryptionKey();
    // Tras el primer desbloqueo: el GPS sigue funcionando con el teléfono bloqueado.
    // Solo en este dispositivo: no pasa a copias de seguridad ni a otro teléfono.
    const stored = await Keychain.setGenericPassword('smaytago', key, {
        service,
        accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    if (!stored) throw new Error('Keychain unavailable');
    return key;
}

type PrepareOptions = {
    open?: (key: string, id: string) => KeyValueStore;
    /** El MMKV sin nombre de la app anterior a la común (por defecto, el de verdad). */
    legacyDefault?: Pick<MMKV, 'contains' | 'remove' | 'trim'> | null;
    namespace?: string;
};

/**
 * Abre el almacén cifrado del conductor. Se llama una vez, ya elegido el país y
 * antes de pintar la sesión (CountryEntry). Pasa allí el token y la ficha que
 * hubiera en claro en el almacén del país, los borra de él y compacta el fichero;
 * y borra los tokens en claro que la app anterior a la común dejó en el MMKV sin
 * nombre (la app común no los usa: hay que volver a entrar). Si el llavero no
 * responde, la sesión queda solo en memoria: nada se escribe sin cifrar.
 */
export function prepareSecureStorage(options: PrepareOptions = {}): Promise<void> {
    if (secureReady) return Promise.resolve();
    if (preparing) return preparing;
    const ns = options.namespace ?? namespace;
    const open = options.open ?? ((key: string, id: string) => createMMKV({ id, encryptionKey: key, encryptionType: 'AES-256' }));
    preparing = (async () => {
        let secure: KeyValueStore | null = null;
        try {
            secure = open(await loadOrCreateEncryptionKey(secureKeychainService(ns)), secureStorageId(ns));
        } catch {
            console.warn('[storage] Secure storage unavailable, driver session kept in memory only');
        }

        let moved = false;
        for (const key of SECRET_KEYS) {
            const fresh = memoryStore.getString(key);
            const legacy = nativeStorage.contains(key) ? nativeStorage.getString(key) : undefined;
            const value = fresh ?? legacy;
            if (secure && value !== undefined && (fresh !== undefined || !secure.contains(key))) {
                secure.set(key, value);
            } else if (!secure && fresh === undefined && legacy !== undefined) {
                memoryStore.set(key, legacy);
            }
            if (nativeStorage.contains(key)) {
                nativeStorage.remove(key);
                moved = true;
            }
        }
        if (moved) nativeStorage.trim();

        try {
            const old = options.legacyDefault === undefined ? createMMKV() : options.legacyDefault;
            if (old && (old as unknown) !== nativeStorage) {
                let wiped = false;
                for (const key of ORPHAN_KEYS) {
                    if (old.contains(key)) {
                        old.remove(key);
                        wiped = true;
                    }
                }
                if (wiped) old.trim();
            }
        } catch {
            // Sin almacén antiguo: nada que borrar.
        }

        if (secure) {
            memoryStore.clearAll();
            secureStore = secure;
        }
        secureReady = true;
        parsedValueCache.clear();
        SECRET_KEYS.forEach(notifySecret);
        readyListeners.forEach((listener) => listener());
    })();
    return preparing;
}

export const isSecureStorageReady = () => secureReady;

/** `true` cuando la sesión ya se puede leer (CountryEntry espera a esto). */
export function useSecureStorageReady(): boolean {
    return useSyncExternalStore(
        useCallback((onChange) => {
            readyListeners.add(onChange);
            return () => readyListeners.delete(onChange);
        }, []),
        isSecureStorageReady,
        isSecureStorageReady
    );
}

/** Solo para pruebas: vuelve al estado de arranque. */
export function resetSecureStorageForTests() {
    memoryStore.clearAll();
    secureStore = memoryStore;
    secureReady = false;
    preparing = null;
    parsedValueCache.clear();
}

/**
 * El almacén que usa toda la app: mismo uso que el MMKV del país, pero las
 * claves de la sesión del conductor van al cifrado. Lo que no se toca aquí
 * (getAllKeys, trim…) va directo al MMKV del país.
 */
const routed = {
    contains: (key: string) => storeFor(key).contains(key),
    getString: (key: string) => storeFor(key).getString(key),
    getNumber: (key: string) => storeFor(key).getNumber(key),
    getBoolean: (key: string) => storeFor(key).getBoolean(key),
    set: (key: string, value: RawValue) => {
        storeFor(key).set(key, value);
        parsedValueCache.delete(key);
        if (isSecret(key)) notifySecret(key);
    },
    remove: (key: string) => {
        const removed = storeFor(key).remove(key);
        parsedValueCache.delete(key);
        if (isSecret(key)) notifySecret(key);
        return removed;
    },
    clearAll: () => {
        nativeStorage.clearAll();
        secureStore.clearAll();
        memoryStore.clearAll();
        parsedValueCache.clear();
        SECRET_KEYS.forEach(notifySecret);
    },
    addOnValueChangedListener: (listener: (key: string) => void) => {
        const native = nativeStorage.addOnValueChangedListener(listener);
        secretListeners.add(listener);
        return {
            remove: () => {
                native.remove();
                secretListeners.delete(listener);
            },
        };
    },
};
const router = new Proxy(nativeStorage as MMKV, {
    get(target, prop, receiver) {
        if (Object.prototype.hasOwnProperty.call(routed, prop)) return routed[prop as keyof typeof routed];
        const value = Reflect.get(target, prop, receiver === router ? target : receiver);
        return typeof value === 'function' ? value.bind(target) : value;
    },
}) as MMKV;

function deserializeStoredString(key: string, value: string): StorageValue {
    const cached = parsedValueCache.get(key);
    if (cached?.rawValue === value) {
        return cached.value;
    }

    try {
        const parsed = JSON.parse(value);
        const normalizedValue = typeof parsed === 'object' || Array.isArray(parsed) ? parsed : value;
        parsedValueCache.set(key, { rawValue: value, value: normalizedValue });
        return normalizedValue;
    } catch {
        parsedValueCache.set(key, { rawValue: value, value });
        return value;
    }
}

function getStoredValue<T = StorageValue>(key: string, instance: KeyValueStore = router): T | undefined {
    if (!instance.contains(key)) {
        return undefined;
    }

    const stringValue = instance.getString(key);
    if (stringValue !== undefined) {
        return deserializeStoredString(key, stringValue) as T;
    }

    const numberValue = instance.getNumber(key);
    if (numberValue !== undefined) {
        return numberValue as T;
    }

    return instance.getBoolean(key) as T | undefined;
}

function setStoredValue(key: string, value: StorageValue | ArrayBuffer, instance: KeyValueStore = router): void {
    if (value === undefined) {
        instance.remove(key);
        parsedValueCache.delete(key);
        return;
    }

    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value instanceof ArrayBuffer) {
        instance.set(key, value);
        parsedValueCache.delete(key);
        return;
    }

    instance.set(key, JSON.stringify(value));
    parsedValueCache.delete(key);
}

function createStorageCompatibility(instance: MMKV) {
    const compat = {
        setString: (key: string, value: string) => instance.set(key, value),
        getInt: (key: string) => instance.getNumber(key),
        setInt: (key: string, value: number) => instance.set(key, value),
        getBool: (key: string) => instance.getBoolean(key),
        setBool: (key: string, value: boolean) => instance.set(key, value),
        getArray: (key: string) => {
            const value = getStoredValue(key, instance);
            return Array.isArray(value) ? value : undefined;
        },
        setArray: (key: string, value: unknown[]) => setStoredValue(key, value, instance),
        getMap: (key: string) => getStoredValue(key, instance),
        setMap: (key: string, value: StorageValue) => setStoredValue(key, value, instance),
        removeItem: (key: string) => instance.remove(key),
        clearStore: () => instance.clearAll(),
    };
    return new Proxy(instance, {
        get(target, prop, receiver) {
            if (Object.prototype.hasOwnProperty.call(compat, prop)) return compat[prop as keyof typeof compat];
            return Reflect.get(target, prop, receiver);
        },
    }) as MMKV & typeof compat;
}

// Initialize MMKV storage once, ensuring it is a singleton.
export const storage = createStorageCompatibility(router);

// Preserve the legacy tuple contract while using the maintained native module.
function useStorage<T = StorageValue>(key: string, defaultValue?: T): [T | undefined, StorageSetter<T>] {
    const defaultValueRef = useRef(defaultValue);
    const keyRef = useRef(key);

    if (keyRef.current !== key) {
        keyRef.current = key;
        defaultValueRef.current = defaultValue;
    }

    const value = useSyncExternalStore(
        useCallback(
            (onStoreChange) => {
                const listener = storage.addOnValueChangedListener((changedKey) => {
                    if (changedKey === key) {
                        onStoreChange();
                    }
                });

                return () => listener.remove();
            },
            [key]
        ),
        useCallback(() => getStoredValue<T>(key), [key]),
        useCallback(() => getStoredValue<T>(key), [key])
    );

    const setValue = useCallback<StorageSetter<T>>(
        (nextValue) => {
            const valueToStore = typeof nextValue === 'function' ? nextValue(getStoredValue<T>(key) ?? defaultValueRef.current) : nextValue;
            setStoredValue(key, valueToStore as StorageValue);
        },
        [key]
    );

    return [value === undefined ? defaultValueRef.current : value, setValue];
}

function useMMKVStorage<T = StorageValue>(key: string, _storage = storage, defaultValue?: T): [T | undefined, StorageSetter<T>] {
    return useStorage<T>(key, defaultValue);
}

// Utility functions for direct access.
const getString = (key: string) => storage.getString(key);
const setString = (key: string, value: string) => storage.setString(key, value);
const getInt = (key: string) => storage.getInt(key);
const setInt = (key: string, value: number) => storage.setInt(key, value);
const getBool = (key: string) => storage.getBool(key);
const setBool = (key: string, value: boolean) => storage.setBool(key, value);
const getArray = (key: string) => storage.getArray(key);
const setArray = (key: string, value: any[]) => storage.setArray(key, value);

// Custom methods for setting, getting, removing, and clearing maps
const set = (key: string, value: any) => storage.setMap(key, value);
const get = (key: string) => storage.getMap(key);
const getMap = (key: string) => storage.getMap(key);
const setMap = (key: string, value: any) => storage.setMap(key, value);
const remove = (key: string) => storage.removeItem(key);
const clear = () => storage.clearStore();

// Export the hook and individual utility functions
export { useStorage, useMMKVStorage, getString, setString, getInt, setInt, getBool, setBool, getArray, setArray, set, get, getMap, setMap, remove, clear };

export default useStorage;
