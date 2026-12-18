/**
 * SmaytaGo: sonido y vibración de una oferta de viaje mientras espera respuesta.
 *
 * - Vibración: la del sistema (`Vibration`), repetida, más seguida al final.
 * - Sonido: una notificación local con el tono propio de Smayta
 *   (`smayta_oferta.wav`), que se repite cada `RING_EVERY_MS` mientras la oferta
 *   sigue abierta. Con la app delante no enseña el aviso (solo suena: ya se ve la
 *   oferta en pantalla); con la app detrás o la pantalla apagada sale como aviso
 *   que suena aunque el móvil esté en «solo vibrar» si el canal lo permite.
 * - En Android el tono va en el canal `smayta_ofertas` (importancia máxima). Si
 *   el conductor lo silencia en los ajustes del móvil, solo vibra.
 */
import { Platform, Vibration } from 'react-native';
import { Notifications } from 'react-native-notifications';
import { HURRY_SECONDS, vibrationPattern } from './smayta-offer';

export const OFFER_CHANNEL_ID = 'smayta_ofertas';
export const OFFER_SOUND = 'smayta_oferta.wav';
export const OFFER_NOTIFICATION_ID = 46101;
export const RING_EVERY_MS = 4000;

const isNative = Platform.OS === 'ios' || Platform.OS === 'android';

let channelReady = false;
let timer: ReturnType<typeof setInterval> | null = null;
let ringingKey: string | null = null;
let hurry = false;

/** Crea (una vez) el canal de Android con el tono y la vibración de las ofertas. */
export function ensureOfferChannel(name: string, description: string) {
    if (channelReady || Platform.OS !== 'android') return;
    try {
        Notifications.setNotificationChannel({
            channelId: OFFER_CHANNEL_ID,
            name,
            description,
            importance: 5,
            enableVibration: true,
            enableLights: true,
            lightColor: '#C0571A',
            soundFile: OFFER_SOUND,
            vibrationPattern: [0, 700, 600, 700],
        });
        channelReady = true;
    } catch (error) {
        console.warn('[Oferta] No se pudo crear el canal de avisos:', error);
    }
}

function postSound(text: { title: string; body: string }, key: string) {
    if (!isNative) return;
    try {
        Notifications.postLocalNotification(
            {
                title: text.title,
                body: text.body,
                sound: OFFER_SOUND,
                // Lo lee NotificationContext para no tapar la oferta con un aviso con la app delante.
                smayta_offer: key,
                android_channel_id: OFFER_CHANNEL_ID,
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
    Vibration.vibrate(vibrationPattern(seconds), true);
    postSound(text, key);
    timer = setInterval(() => postSound(text, key), RING_EVERY_MS);
}

/** En los últimos segundos vibra más seguido. */
export function updateRinging(key: string, seconds: number) {
    if (ringingKey !== key) return;
    if (seconds <= HURRY_SECONDS && !hurry) {
        hurry = true;
        Vibration.cancel();
        Vibration.vibrate(vibrationPattern(seconds), true);
    }
}

/** Para el sonido, la vibración y quita el aviso. */
export function stopRinging() {
    if (timer) clearInterval(timer);
    timer = null;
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
