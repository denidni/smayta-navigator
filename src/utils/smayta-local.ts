/** SmaytaGo: lo que se guarda solo en este teléfono (contactos de emergencia y cómo avisa la app). */
import { useSyncExternalStore } from 'react';
import { createMMKV } from 'react-native-mmkv';

// Un almacén aparte: «Vaciar caché» y cerrar sesión no borran los contactos ni cómo avisa la app.
export const store = createMMKV({ id: 'smayta-seguridad' });
const listeners = new Set<() => void>();
export const changed = () => listeners.forEach((listener) => listener());
export const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/** Cómo avisa la app de las ofertas y de los cambios del viaje. */
export type AlertPref = 'sound' | 'vibration' | 'voice';
const PREF_DEFAULT: Record<AlertPref, boolean> = { sound: true, vibration: true, voice: false };

export const alertPref = (pref: AlertPref): boolean => store.getBoolean(`aviso_${pref}`) ?? PREF_DEFAULT[pref];

export function setAlertPref(pref: AlertPref, on: boolean) {
    store.set(`aviso_${pref}`, on);
    changed();
}

export const useAlertPref = (pref: AlertPref): boolean =>
    useSyncExternalStore(
        subscribe,
        () => alertPref(pref),
        () => alertPref(pref)
    );
