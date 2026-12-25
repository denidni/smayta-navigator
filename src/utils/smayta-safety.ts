/**
 * SmaytaGo: seguridad del conductor (docs/transporte.md del repo de Smayta,
 * «Seguridad del conductor»). Los números de emergencia van en la app y los
 * contactos de confianza se guardan solo en este teléfono: las dos cosas
 * funcionan sin internet y sin cuenta.
 */
import { useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';
import { config } from './index';
import { changed, store, subscribe } from './smayta-local';
import { toast } from './toast';
import { translate } from './localize';

export type EmergencyNumber = { key: 'all' | 'gendarmerie' | 'police' | 'civil'; number: string };

/**
 * España: 112 (todas las emergencias). Argelia: los números cortos nacionales,
 * gratuitos desde fijo y móvil. Si cambian, se cambian aquí.
 */
export const EMERGENCY_NUMBERS: Record<'ES' | 'DZ', EmergencyNumber[]> = {
    ES: [{ key: 'all', number: '112' }],
    DZ: [
        { key: 'gendarmerie', number: '1055' },
        { key: 'police', number: '1548' },
        { key: 'civil', number: '1021' },
    ],
};

export const appCountry = (): 'ES' | 'DZ' => (String(config('DEFAULT_COUNTRY', 'es')).trim().toUpperCase() === 'DZ' ? 'DZ' : 'ES');

export type EmergencyContact = { name: string; phone: string };
export const MAX_CONTACTS = 3;

/** Los contactos son de cada conductor: en un teléfono compartido no se ven los de otro. */
const contactsKey = (driverId: string) => `contactos_${driverId}`;

export const cleanPhone = (value: string) =>
    value
        .trim()
        .replace(/^00/, '+')
        .replace(/(?!^\+)[^\d]/g, '');
export const validPhone = (value: string) => /^\+?\d{6,15}$/.test(cleanPhone(value));

function parseContacts(raw: string): EmergencyContact[] {
    try {
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list.filter((c) => typeof c?.name === 'string' && typeof c?.phone === 'string').slice(0, MAX_CONTACTS) : [];
    } catch {
        return [];
    }
}

export const getContacts = (driverId: string) => parseContacts(store.getString(contactsKey(driverId)) ?? '[]');

export function saveContacts(driverId: string, contacts: EmergencyContact[]) {
    store.set(contactsKey(driverId), JSON.stringify(contacts.slice(0, MAX_CONTACTS)));
    changed();
}

export function useContacts(driverId: string): EmergencyContact[] {
    const read = () => store.getString(contactsKey(driverId)) ?? '[]';
    return parseContacts(useSyncExternalStore(subscribe, read, read));
}

export type Position = { lat: number; lng: number; at: Date | null };

/** La última posición que conoce el teléfono, con su hora; null si no la hay. */
export function positionOf(location: any): Position | null {
    const lat = Number(location?.coords?.latitude);
    const lng = Number(location?.coords?.longitude);
    if (location?.coords?.latitude == null || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
    const at = location.timestamp ? new Date(location.timestamp) : null;
    return { lat, lng, at: at && !Number.isNaN(at.getTime()) ? at : null };
}

export const coordsText = (p: Position) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
export const mapLink = (p: Position) => `https://www.google.com/maps?q=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

/** A más de unos 10 km/h está conduciendo: no se escribe. Una velocidad de hace rato no cuenta. */
const DRIVING_MPS = 2.8;
const FRESH_MS = 60_000;
export function isDriving(location: any, now = Date.now()): boolean {
    const at = positionOf(location)?.at;
    return Number(location?.coords?.speed) >= DRIVING_MPS && !!at && now - at.getTime() < FRESH_MS;
}

/** Abre el teléfono con el número puesto: la llamada la confirma siempre la persona. */
export async function dial(number: string) {
    try {
        await Linking.openURL(`tel:${number}`);
    } catch {
        toast.error(translate('Smayta.safety.dialError', { number }));
    }
}

export const smsUrl = (phone: string, body: string) => `sms:${phone}${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(body)}`;

/** Prepara un SMS para un contacto: sale sin internet y lo envía la persona. */
export async function textContact(phone: string, body: string) {
    try {
        await Linking.openURL(smsUrl(phone, body));
    } catch {
        toast.error(translate('Smayta.safety.smsError'));
    }
}
