// SmaytaGo: el GPS en segundo plano guarda su propia copia del token del
// conductor y una cola de posiciones. Al salir (a mano, por un 401 o desde
// «Cerrar todas las sesiones») se para y se borra todo eso del teléfono, para
// que no siga mandando con un token que ya no es de nadie.
import BackgroundGeolocation from './background-location';

const forget = () => undefined;

export async function resetTracking(plugin = BackgroundGeolocation) {
    // Cada paso por separado: si uno falla, los demás se hacen igual.
    for (const step of ['stop', 'destroyLocations', 'reset']) {
        try {
            await plugin?.[step]?.(step === 'reset' ? {} : undefined);
        } catch {
            forget();
        }
    }
}

/** Un 401 al mandar posiciones (iOS: Transistorsoft; Android: SmaytaLocation) cierra la sesión del conductor. */
export function watchTrackingUnauthorized(onUnauthorized, plugin = BackgroundGeolocation) {
    const subscription = plugin?.onHttp?.((response) => {
        if (Number(response?.status) === 401) onUnauthorized();
    });
    return () => subscription?.remove?.();
}
