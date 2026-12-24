/**
 * SmaytaGo: sonido y vibración de una oferta de viaje mientras espera respuesta.
 *
 * - Vibración: la del sistema (`Vibration`), repetida, más seguida al final.
 * - Sonido: una notificación local con el tono propio de Smayta
 *   (`smayta_oferta.wav`), que se repite cada `RING_EVERY_MS` mientras la oferta
 *   sigue abierta. Con la app delante no enseña el aviso (solo suena: ya se ve la
 *   oferta en pantalla); con la app detrás o la pantalla apagada sale como aviso
 *   que suena aunque el móvil esté en «solo vibrar» si el canal lo permite.
 * - Cada conductor puede apagar el sonido, la vibración o los dos en «Avisos y
 *   voz»: la oferta y su tiempo se siguen viendo.
 * - En Android el tono va en el canal `smayta_ofertas` (importancia máxima). Si
 *   el conductor lo silencia en los ajustes del móvil, solo vibra.
 */
import { AppState, Platform, Vibration } from 'react-native';
import { Notifications } from 'react-native-notifications';
import { HURRY_SECONDS, vibrationPattern } from './smayta-offer';
import { alertPref } from './smayta-local';

export const OFFER_CHANNEL_ID = 'smayta_ofertas';
/** Android decide el sonido y la vibración por canal: uno por cada combinación que no es la normal. */
export const OFFER_CHANNEL_NO_VIBRATION = 'smayta_ofertas_sin_vibrar';
export const OFFER_CHANNEL_SILENT = 'smayta_ofertas_silencio';
export const OFFER_SOUND = 'smayta_oferta.wav';
export const OFFER_NOTIFICATION_ID = 46101;
export const RING_EVERY_MS = 4000;

const isNative = Platform.OS === 'ios' || Platform.OS === 'android';

let channelReady = false;
let timer: ReturnType<typeof setInterval> | null = null;
let ringingKey: string | null = null;
let hurry = false;
let leaving: { remove: () => void } | null = null;

/** Crea (una vez) el canal de Android con el tono y la vibración de las ofertas. */
export function ensureOfferChannel(name: string, description: string, quiet: { noVibration: string; silent: string }) {
    if (channelReady || Platform.OS !== 'android') return;
    try {
        const base = { description, importance: 5 as const, enableLights: true, lightColor: '#C0571A' };
        Notifications.setNotificationChannel({ ...base, channelId: OFFER_CHANNEL_ID, name, enableVibration: true, soundFile: OFFER_SOUND, vibrationPattern: [0, 700, 600, 700] });
        Notifications.setNotificationChannel({
            ...base,
            channelId: OFFER_CHANNEL_NO_VIBRATION,
            name: quiet.noVibration,
            enableVibration: false,
            soundFile: OFFER_SOUND,
        });
        // Importancia baja: Android no hace sonar ni vibrar el aviso.
        Notifications.setNotificationChannel({ ...base, channelId: OFFER_CHANNEL_SILENT, name: quiet.silent, importance: 2, enableVibration: false });
        channelReady = true;
    } catch (error) {
        console.warn('[Oferta] No se pudo crear el canal de avisos:', error);
    }
}

function postSound(text: { title: string; body: string }, key: string) {
    if (!isNative) return;
    const sound = alertPref('sound');
    // Con la app delante y sin sonido no hay nada que avisar: la oferta ya se ve.
    if (!sound && AppState.currentState === 'active') return;
    try {
        Notifications.postLocalNotification(
            {
                title: text.title,
                body: text.body,
                ...(sound ? { sound: OFFER_SOUND } : {}),
                // Lo lee NotificationContext para no tapar la oferta con un aviso con la app delante.
                smayta_offer: key,
                android_channel_id: !sound ? OFFER_CHANNEL_SILENT : alertPref('vibration') ? OFFER_CHANNEL_ID : OFFER_CHANNEL_NO_VIBRATION,
            } as any,
            OFFER_NOTIFICATION_ID
        );
    } catch (error) {
        console.warn('[Oferta] No se pudo hacer sonar la oferta:', error);
    }
}

/** Empieza a sonar y vibrar por esta oferta (si ya sonaba por ella, no hace nada). */
export function startRinging(key: string, text: { title: string; body: string }, seconds: number) {
    if (ringingKey === key) return;
    stopRinging();
    ringingKey = key;
    hurry = false;
    if (alertPref('vibration')) Vibration.vibrate(vibrationPattern(seconds), true);
    postSound(text, key);
    if (alertPref('sound')) {
        timer = setInterval(() => postSound(text, key), RING_EVERY_MS);
    } else if (AppState.currentState === 'active') {
        // Sin sonido y con la app delante no ha salido aviso: sale, callado, si se va de la app con la oferta pendiente.
        leaving = AppState.addEventListener('change', (state) => {
            if (state !== 'background') return;
            leaving?.remove();
            leaving = null;
            postSound(text, key);
        });
    }
}

/** En los últimos segundos vibra más seguido. */
export function updateRinging(key: string, seconds: number) {
    if (ringingKey !== key) return;
    if (seconds <= HURRY_SECONDS && !hurry) {
        hurry = true;
        Vibration.cancel();
        if (alertPref('vibration')) Vibration.vibrate(vibrationPattern(seconds), true);
    }
}

/** Para el sonido, la vibración y quita el aviso. */
export function stopRinging() {
    if (timer) clearInterval(timer);
    timer = null;
    leaving?.remove();
    leaving = null;
    if (ringingKey !== null) Vibration.cancel();
    ringingKey = null;
    hurry = false;
    if (!isNative) return;
    try {
        // Solo el aviso de la oferta: los demás (mensajes, viajes) se quedan.
        Notifications.cancelLocalNotification(OFFER_NOTIFICATION_ID);
        if (Platform.OS === 'ios') Notifications.ios.removeDeliveredNotifications([String(OFFER_NOTIFICATION_ID)]);
    } catch {
        // Nada que quitar.
    }
}

export const isRinging = (key?: string) => (key ? ringingKey === key : ringingKey !== null);
