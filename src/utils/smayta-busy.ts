/**
 * SmaytaGo: ¿está el conductor escribiendo o cerrando un viaje?
 *
 * Mientras lo está, un viaje nuevo no le tapa la pantalla: sale un aviso pequeño
 * con la cuenta atrás (`OfferBanner`) y suena igual. Las pantallas que no se
 * deben tapar (prueba de entrega, resumen del viaje, cancelar, mis cancelaciones) lo dicen con
 * `useBusyScreen`; con el teclado abierto se sabe solo.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Keyboard } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

const reasons = new Map<string, number>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
const snapshot = () => reasons.size > 0;

/** Marca que está ocupado; la función que devuelve lo quita (se puede llamar varias veces). */
export function startBusy(reason: string): () => void {
    let active = true;
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    listeners.forEach((listener) => listener());
    return () => {
        if (!active) return;
        active = false;
        const left = (reasons.get(reason) ?? 1) - 1;
        if (left > 0) reasons.set(reason, left);
        else reasons.delete(reason);
        listeners.forEach((listener) => listener());
    };
}

/** Esta pantalla no se tapa mientras está delante. */
export function useBusyScreen(reason: string) {
    useFocusEffect(useCallback(() => startBusy(reason), [reason]));
}

/** Lo mismo que `useBusy`, para mirarlo en un momento dado. */
export const isBusy = (): boolean => snapshot() || (Keyboard.isVisible?.() ?? false);

/** Ocupado: una pantalla que no se tapa o el teclado abierto. */
export function useBusy(): boolean {
    const [typing, setTyping] = useState(() => Keyboard.isVisible?.() ?? false);
    useEffect(() => {
        const shown = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
        const hidden = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
        return () => {
            shown.remove();
            hidden.remove();
        };
    }, []);
    return useSyncExternalStore(subscribe, snapshot, snapshot) || typing;
}
