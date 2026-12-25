/**
 * SmaytaGo: cobrar un viaje acercando los móviles.
 *
 * En Android, el móvil del conductor hace de etiqueta NFC con el enlace de pago
 * (android/app/src/main/java/io/fleetbase/navigator/cobro). El iPhone no deja
 * que una app haga de etiqueta en nuestros países: allí se cobra con el QR.
 */
import { NativeModules } from 'react-native';

/** `off`: el móvil lo tiene pero está apagado. `none`: este móvil no puede; solo QR. */
export type NfcState = 'on' | 'off' | 'none';

const native = () => NativeModules.SmaytaCollect;

export async function nfcState(): Promise<NfcState> {
    try {
        const state = await native()?.getState();
        if (!state?.supported) return 'none';
        return state.enabled ? 'on' : 'off';
    } catch {
        return 'none';
    }
}

/** Enseña el enlace por NFC hasta que caduque. Si falla, queda el QR. */
export async function showByNfc(url: string, expiresAt: string): Promise<void> {
    try {
        await native()?.start(url, new Date(expiresAt).getTime());
    } catch {
        // Sin NFC: el cliente escanea el QR.
    }
}

export async function stopNfc(): Promise<void> {
    try {
        await native()?.stop();
    } catch {
        // Nada que quitar.
    }
}

export async function openNfcSettings(): Promise<void> {
    try {
        await native()?.openSettings();
    } catch {
        // Se enciende desde los ajustes del móvil.
    }
}
