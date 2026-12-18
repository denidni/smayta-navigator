// SmaytaGo: el token y la ficha del conductor van en un almacén cifrado del país,
// con una clave del llavero del sistema, nunca en el almacén del país sin cifrar.
// La cuenta Smayta no pasa por aquí (tiene su sesión propia en el llavero).

const mockKeychain = new Map();
let mockKeychainFails = false;

jest.mock('react-native-keychain', () => ({
    ACCESSIBLE: { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AccessibleAfterFirstUnlockThisDeviceOnly' },
    getGenericPassword: jest.fn(async ({ service }) => {
        if (mockKeychainFails) throw new Error('no keychain');
        const password = mockKeychain.get(service);
        return password ? { username: 'smaytago', password, service } : false;
    }),
    setGenericPassword: jest.fn(async (_user, password, { service }) => {
        if (mockKeychainFails) throw new Error('no keychain');
        mockKeychain.set(service, password);
        return { service };
    }),
}));

jest.mock('react-native-config', () => ({ APP_IDENTIFIER: 'com.smayta.transporte' }));

// MMKV en memoria (el paquete real no se transforma en Jest).
jest.mock('react-native-mmkv', () => {
    const instances = new Map();
    const create = () => {
        const values = new Map();
        const listeners = new Set();
        const emit = (key) => listeners.forEach((l) => l(key));
        return {
            contains: (k) => values.has(k),
            getString: (k) => (typeof values.get(k) === 'string' ? values.get(k) : undefined),
            getNumber: (k) => (typeof values.get(k) === 'number' ? values.get(k) : undefined),
            getBoolean: (k) => (typeof values.get(k) === 'boolean' ? values.get(k) : undefined),
            set: (k, v) => {
                values.set(k, v);
                emit(k);
            },
            remove: (k) => {
                const had = values.delete(k);
                emit(k);
                return had;
            },
            clearAll: () => values.clear(),
            trim: () => {},
            addOnValueChangedListener: (l) => {
                listeners.add(l);
                return { remove: () => listeners.delete(l) };
            },
        };
    };
    return {
        createMMKV: (options) => {
            const id = options?.id ?? 'mmkv.default';
            if (!instances.has(id)) instances.set(id, create());
            return instances.get(id);
        },
    };
});


const load = (country = 'es') => {
    let mod;
    jest.isolateModules(() => {
        require('../src/utils/smayta-country-profile').selectCountry(country, null);
        mod = { ...require('../src/hooks/use-storage'), Keychain: require('react-native-keychain'), mmkv: require('react-native-mmkv') };
    });
    return mod;
};

const fakeSecure = (calls) => (key, id) => {
    calls.push({ key, id });
    const values = new Map();
    return {
        contains: (k) => values.has(k),
        getString: (k) => (typeof values.get(k) === 'string' ? values.get(k) : undefined),
        getNumber: () => undefined,
        getBoolean: () => undefined,
        set: (k, v) => values.set(k, v),
        remove: (k) => values.delete(k),
        clearAll: () => values.clear(),
        values,
    };
};

const fakeOld = (entries = {}) => {
    const values = new Map(Object.entries(entries));
    return { contains: (k) => values.has(k), remove: (k) => values.delete(k), trim: jest.fn(), values };
};

beforeEach(() => {
    mockKeychain.clear();
    mockKeychainFails = false;
    jest.clearAllMocks();
});

test('creates a random 32 character key from the full alphabet', () => {
    const { createEncryptionKey } = load();
    expect(createEncryptionKey((bytes) => bytes.map((_, i) => i * 8))).toHaveLength(32);
    expect(createEncryptionKey((bytes) => bytes.fill(255))).toBe('_'.repeat(32));
});

test('the driver token and card never reach the country storage in clear text', async () => {
    const s = load();
    const calls = [];
    await s.prepareSecureStorage({ open: fakeSecure(calls), legacyDefault: null });

    s.storage.set('_driver_token', '42|tok');
    s.storage.setMap('driver', { id: 'd1', token: '42|tok' });
    s.storage.set('driver_session_issuer', JSON.stringify({ country: 'es' }));
    s.setString('_smayta_token', 'legacy-account');

    // El MMKV del país (el de verdad, en memoria en Jest) no tiene el token.
    const raw = s.mmkv.createMMKV({ id: 'smaytago.es.v1' });
    expect(s.storage.getString('_driver_token')).toBe('42|tok');
    expect(s.getMap('driver')).toEqual({ id: 'd1', token: '42|tok' });
    expect(calls[0].id).toBe('smaytago.es.v1.seguro');
    expect(calls[0].key).toBe(mockKeychain.get('com.smayta.transporte.conductor.smaytago.es.v1'));
    expect(s.Keychain.setGenericPassword).toHaveBeenCalledWith('smaytago', calls[0].key, expect.objectContaining({ accessible: 'AccessibleAfterFirstUnlockThisDeviceOnly' }));
    expect(raw.contains('_driver_token')).toBe(false);
    expect(raw.contains('driver')).toBe(false);
    // Lo que no es del conductor sigue en el almacén del país (la cuenta Smayta lo lee de ahí para pasarlo a su llavero).
    expect(raw.contains('driver_session_issuer')).toBe(true);
    expect(raw.getString('_smayta_token')).toBe('legacy-account');

    s.storage.remove('_driver_token');
    expect(s.getString('_driver_token')).toBeUndefined();
});

test('listeners hear changes of the encrypted keys (the app reacts to login and logout)', async () => {
    const s = load();
    await s.prepareSecureStorage({ open: fakeSecure([]), legacyDefault: null });
    const heard = [];
    const sub = s.storage.addOnValueChangedListener((key) => heard.push(key));
    s.storage.set('_driver_token', '42|tok');
    s.storage.remove('_driver_token');
    sub.remove();
    s.storage.set('_driver_token', 'x');
    expect(heard).toEqual(['_driver_token', '_driver_token']);
});

test('moves a token left in clear text in the country storage and wipes it', async () => {
    const s = load();
    const raw = s.mmkv.createMMKV({ id: 'smaytago.es.v1' });
    raw.set('_driver_token', '42|old');
    raw.set('driver', JSON.stringify({ id: 'd1', token: '42|old' }));
    const trim = jest.spyOn(raw, 'trim');
    await s.prepareSecureStorage({ open: fakeSecure([]), legacyDefault: null });
    expect(raw.contains('_driver_token')).toBe(false);
    expect(raw.contains('driver')).toBe(false);
    expect(trim).toHaveBeenCalled();
    expect(s.getString('_driver_token')).toBe('42|old');
});

test('wipes the clear-text tokens the old single-country app left behind', async () => {
    const s = load();
    const old = fakeOld({ _driver_token: 'old', driver: '{}', _smayta_token: 'old-account', _locale: 'es' });
    await s.prepareSecureStorage({ open: fakeSecure([]), legacyDefault: old });
    expect([...old.values.keys()]).toEqual(['_locale']);
    expect(old.trim).toHaveBeenCalled();
});

test('Spain and Algeria use different stores and keys', async () => {
    const files = new Map();
    const opened = [];
    const open = (key, id) => {
        opened.push({ key, id });
        if (!files.has(id)) files.set(id, new Map());
        const values = files.get(id);
        return {
            contains: (k) => values.has(k),
            getString: (k) => values.get(k),
            getNumber: () => undefined,
            getBoolean: () => undefined,
            set: (k, v) => values.set(k, v),
            remove: (k) => values.delete(k),
            clearAll: () => values.clear(),
        };
    };
    const spain = load('es');
    await spain.prepareSecureStorage({ open, legacyDefault: null });
    spain.storage.set('_driver_token', '42|es');
    const algeria = load('dz');
    await algeria.prepareSecureStorage({ open, legacyDefault: null });
    expect(algeria.getString('_driver_token')).toBeUndefined();
    expect(opened.map((o) => o.id)).toEqual(['smaytago.es.v1.seguro', 'smaytago.dz.v1.seguro']);
    expect(opened[0].key).not.toBe(opened[1].key);
    expect(mockKeychain.has('com.smayta.transporte.conductor.smaytago.dz.v1')).toBe(true);
});

test('reuses the key already in the keychain', async () => {
    const s = load();
    mockKeychain.set('com.smayta.transporte.conductor.smaytago.es.v1', 'k'.repeat(32));
    const calls = [];
    await s.prepareSecureStorage({ open: fakeSecure(calls), legacyDefault: null });
    expect(calls[0].key).toBe('k'.repeat(32));
    expect(s.Keychain.setGenericPassword).not.toHaveBeenCalled();
});

test('without keychain the session stays in memory, never in clear text', async () => {
    mockKeychainFails = true;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const s = load();
    const raw = s.mmkv.createMMKV({ id: 'smaytago.es.v1' });
    raw.set('_driver_token', '42|old');
    await s.prepareSecureStorage({ open: fakeSecure([]), legacyDefault: null });
    expect(s.isSecureStorageReady()).toBe(true);
    expect(raw.contains('_driver_token')).toBe(false);
    expect(s.getString('_driver_token')).toBe('42|old');
    s.storage.set('driver', '{}');
    expect(raw.contains('driver')).toBe(false);
    warn.mockRestore();
});

test('values written before the keychain opens are kept and encrypted', async () => {
    const s = load();
    s.storage.set('_driver_token', '42|early');
    let secure;
    const open = fakeSecure([]);
    await s.prepareSecureStorage({ open: (k, id) => (secure = open(k, id)), legacyDefault: null });
    expect(secure.values.get('_driver_token')).toBe('42|early');
});

test('clearing the cache also clears the driver session', async () => {
    const s = load();
    await s.prepareSecureStorage({ open: fakeSecure([]), legacyDefault: null });
    s.storage.set('_driver_token', '42|tok');
    s.storage.clearStore();
    expect(s.getString('_driver_token')).toBeUndefined();
});
