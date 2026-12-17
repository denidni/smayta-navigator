import { verifyApiCountry } from './smayta-country';
import { AppState, Linking, Platform } from 'react-native';
import 'react-native-get-random-values';
import { config } from './index';
import { getLocale } from './localize';
import { smaytaApiUrl, smayta } from './smayta-api';
import { botonesVisibles, bytesABase64url, desafioDe, esVuelta, leerVuelta, urlInicio, type Proveedor } from './smayta-social-url';

export { NOMBRE, type Proveedor } from './smayta-social-url';

/**
 * Entrar en la cuenta Smayta con Google, Apple o Facebook desde la app del
 * conductor. Se abre la página del proveedor en el navegador; la API vuelve a
 * `smaytatransporte://entrar-social` con un código que solo esta app puede
 * canjear, porque lleva el verificador PKCE que se queda en memoria.
 */
const destino = () => `${String(config('APP_LINK_PREFIX', 'smaytatransporte')).replace(/:\/*$/, '')}://entrar-social`;

/** Botones que enseñar (los del servidor del país, con la norma de Apple en iPhone). */
export async function botonesSociales(): Promise<Proveedor[]> {
    try {
        return botonesVisibles(await smayta.socialProviders(), Platform.OS === 'ios');
    } catch {
        return [];
    }
}

/** Espera la vuelta a la app. null si la persona vuelve sin terminar. */
function esperarVuelta(dest: string): Promise<string | null> {
    return new Promise((resolve) => {
        let hecho = false;
        let temporizador: ReturnType<typeof setTimeout> | null = null;
        const fin = (v: string | null) => {
            if (hecho) return;
            hecho = true;
            enlace.remove();
            estado.remove();
            if (temporizador) clearTimeout(temporizador);
            resolve(v);
        };
        const enlace = Linking.addEventListener('url', ({ url }) => {
            if (esVuelta(url, dest)) fin(url);
        });
        // Si vuelve a la app sin pasar por la vuelta (cerró el navegador), se da por cancelado.
        const estado = AppState.addEventListener('change', (s) => {
            if (s !== 'active') return;
            if (temporizador) clearTimeout(temporizador);
            temporizador = setTimeout(() => fin(null), 2500);
        });
        setTimeout(() => fin(null), 10 * 60 * 1000);
    });
}

export type ResultadoSocial = { ok: true } | { error: string } | null;

export async function entrarConProveedor(proveedor: Proveedor): Promise<ResultadoSocial> {
    try { await verifyApiCountry(config); } catch { return {error: 'network'}; }
    const dest = destino();
    const bytes = new Uint8Array(48);
    (globalThis as any).crypto.getRandomValues(bytes);
    const verificador = bytesABase64url(bytes);
    const url = urlInicio({ apiUrl: smaytaApiUrl(), proveedor, destino: dest, desafio: desafioDe(verificador), idioma: getLocale() });

    const vuelta = esperarVuelta(dest);
    await Linking.openURL(url);
    const r = await vuelta;
    if (!r) return null;
    const v = leerVuelta(r);
    if ('error' in v) return v.error === 'cancelado' ? null : v;
    try {
        await smayta.socialExchange(v.codigo, verificador);
        return { ok: true };
    } catch (err: any) {
        return { error: typeof err?.message === 'string' && /^[a-z_]+$/.test(err.message) ? err.message : 'fallo' };
    }
}
