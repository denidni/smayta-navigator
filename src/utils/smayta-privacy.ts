/**
 * SmaytaGo: ocultar los importes en la pantalla (con el cliente al lado o el
 * móvil en el soporte). Se recuerda en este teléfono y vale para todas las
 * pantallas con dinero del conductor.
 */
import { useSyncExternalStore } from 'react';
import { getBool, setBool } from './storage';

const KEY = '_smayta_hide_amounts';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
const snapshot = () => getBool(KEY) === true;

export const MASK = '•••••';

export function toggleAmounts() {
    setBool(KEY, !snapshot());
    listeners.forEach((listener) => listener());
}

export const useHiddenAmounts = (): boolean => useSyncExternalStore(subscribe, snapshot, snapshot);
