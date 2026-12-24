/**
 * SmaytaGo: lee en voz alta las ofertas y los cambios del viaje, con la voz del
 * propio teléfono y en el idioma de la app. Solo si el conductor lo ha
 * encendido en «Avisos y voz». Un teléfono sin voz en ese idioma no lee nada.
 */
import { getLocale } from './localize';
import { alertPref } from './smayta-local';

/** Se prueban en orden: Android conoce «ar» y iOS «ar-SA» o «ar-001». */
const VOICES: Record<string, string[]> = { es: ['es-ES'], en: ['en-GB'], fr: ['fr-FR'], ar: ['ar', 'ar-SA', 'ar-001'] };

let engine: any;
/** El módulo nativo falta en la web y en versiones viejas de la app: entonces no se lee. */
function tts(): any | null {
    if (engine === undefined) {
        try {
            engine = require('@iternio/react-native-tts').default;
        } catch {
            engine = null;
        }
    }
    return engine;
}

let ready: { locale: string; ok: Promise<boolean> } | null = null;

async function prepare(locale: string): Promise<boolean> {
    const voice = tts();
    if (!voice) return false;
    try {
        await voice.getInitStatus();
        await voice.setDucking(true).catch(() => undefined);
    } catch {
        return false;
    }
    for (const language of VOICES[locale] ?? VOICES.es) {
        try {
            await voice.setDefaultLanguage(language);
            return true;
        } catch {
            // Este teléfono no tiene esa voz: se prueba la siguiente.
        }
    }
    return false;
}

/** ¿Puede leer en el idioma de la app? Si falla se vuelve a probar: la voz se puede instalar después. */
export async function voiceReady(): Promise<boolean> {
    const locale = getLocale();
    if (ready?.locale !== locale) ready = { locale, ok: prepare(locale) };
    const current = ready;
    const ok = await current.ok;
    if (!ok && ready === current) ready = null;
    return ok;
}

/** El último texto pedido: el que se calla o se sustituye mientras se prepara la voz no se lee. */
let turn = 0;

/** Lee el texto y deja de leer lo anterior. `force`, para la prueba de los ajustes. */
export async function speak(text: string, { force = false } = {}): Promise<boolean> {
    if (!force && !alertPref('voice')) return false;
    const mine = ++turn;
    if (!(await voiceReady()) || mine !== turn) return false;
    try {
        await tts().stop();
        if (mine !== turn) return false;
        await tts().speak(text);
        return true;
    } catch {
        return false;
    }
}

export function stopSpeaking() {
    turn++;
    if (!engine) return;
    try {
        engine.stop()?.catch?.(() => undefined);
    } catch {
        // No estaba leyendo.
    }
}
