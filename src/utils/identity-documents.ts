import { isDocumentPreviewReadable } from './identity-preview-reading';
import { bestMrz, documentTypeFromMrz } from './identity-result';
import { findMrz } from './mrz';

/**
 * Qué documento ha enseñado la persona, sin que tenga que elegirlo: el país y
 * el tipo salen de la MRZ (o del texto de la tarjeta si la MRZ no se lee).
 * Sirve para los documentos de identidad de España y Argelia (DNI, TIE, CNI y
 * pasaportes) y para el carné de conducir de los dos países.
 */

export type DetectedIdentity = { country: string; document_type: 'dni' | 'nie' | 'cni' | 'passport' | 'id_card' };
export type DetectedLicense = { country: 'ES' | 'DZ' | null; expires_at: string | null };

/** Código de país de la MRZ (ICAO, 3 letras) a ISO de 2 letras, para los países que más vemos. */
const ALPHA2: Record<string, string> = {
    ESP: 'ES', DZA: 'DZ', MAR: 'MA', TUN: 'TN', FRA: 'FR', PRT: 'PT', ITA: 'IT', D: 'DE', DEU: 'DE', ROU: 'RO',
    GBR: 'GB', NLD: 'NL', BEL: 'BE', SEN: 'SN', MLI: 'ML', UTO: 'UT',
};

const plain = (text: string) => text.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** La MRZ de un carné de conducir (Argelia: «DL»): no vale como documento de identidad. */
const isLicenseMrz = (text: string) => findMrz(text)?.document_code.startsWith('D') ?? false;

/** La página del pasaporte con su MRZ de dos líneas legible. */
export function passportReadable(text: string): boolean {
    return isDocumentPreviewReadable(text, 'front', true);
}

/** Anverso de un documento de identidad: la página del pasaporte o el anverso de una tarjeta de España o Argelia. */
export function identityFrontReadable(text: string): boolean {
    if (isLicenseFront(text)) return false;
    return passportReadable(text) || isDocumentPreviewReadable(text, 'front', false);
}

/** Reverso de una tarjeta de identidad: su MRZ de tres líneas, sin ser la de un carné. */
export function identityBackReadable(text: string): boolean {
    const mrz = findMrz(text);
    return Boolean(mrz && !mrz.document_code.startsWith('D') && mrz.format === 'TD1' &&
        mrz.checks.document_number && mrz.checks.birth_date && mrz.checks.expiry_date);
}

/**
 * País y tipo del documento de identidad. `fallbackCountry` es el país del
 * conductor, para un pasaporte de un país que la app no conoce. null si no se
 * sabe qué es (entonces la persona lo elige).
 */
export function detectIdentity(frontText: string, backText: string, fallbackCountry?: string | null): DetectedIdentity | null {
    const mrz = bestMrz([frontText, backText].filter(text => !isLicenseMrz(text)));
    const type = documentTypeFromMrz(mrz);
    if (mrz && type) {
        // Un pasaporte de un país que la app no conoce va con el país del conductor.
        const country = ALPHA2[mrz.issuing_country] ?? (type === 'passport' ? fallbackCountry : null);
        if (country) return { country, document_type: type };
    }
    const front = plain(frontText);
    if (/DOCUMENTO NACIONAL/.test(front)) return { country: 'ES', document_type: 'dni' };
    if (/RESIDENCIA|EXTRANJERO|RESIDENCE PERMIT/.test(front)) return { country: 'ES', document_type: 'nie' };
    if (/بطاقة التعريف|ALGERI/.test(front) || /\b\d{18}\b/.test(front)) return { country: 'DZ', document_type: 'cni' };
    return null;
}

/** Número de identificación nacional argelino (NIN, 18 cifras) leído del anverso de la CNI. */
export function readNin(frontText: string): string | null {
    const found = frontText.replace(/(\d)[ .](?=\d)/g, '$1').match(/\b\d{18}\b/g) ?? [];
    return found.find(nin => !/^(\d)\1{17}$/.test(nin)) ?? null;
}

/* ───────────── Carné de conducir ───────────── */

/** Anverso de un carné de conducir: el de España (modelo europeo) o el de Argelia. */
export function isLicenseFront(text: string): boolean {
    const t = plain(text);
    return /PERMISO DE CONDUC|DRIVING LICEN[CS]E|PERMIS DE CONDUIRE|رخصة السياقة/.test(t);
}

function licenseCountry(text: string): 'ES' | 'DZ' | null {
    const t = plain(text);
    if (/PERMISO DE CONDUC|REINO DE ESPANA|\bESPANA\b/.test(t)) return 'ES';
    if (/ALGERI|رخصة السياقة|الجزائر|\bDZ\b/.test(t) || findMrz(t)?.issuing_country === 'DZA') return 'DZ';
    return null;
}

/** Fechas «dd.mm.aaaa» (o con / o -) del texto, en ISO. */
function dates(text: string): string[] {
    const out: string[] = [];
    for (const [, d, m, y] of text.matchAll(/\b(\d{2})[.\/-](\d{2})[.\/-](\d{4})\b/g)) {
        const iso = `${y}-${m}-${d}`;
        if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) out.push(iso);
    }
    return out;
}

/** Anverso del carné que se puede leer: el título y una fecha de caducidad (campo 4b) por venir. */
export function licenseFrontReadable(text: string, now = new Date()): boolean {
    return isLicenseFront(text) && licenseCountry(text) !== null && readLicenseExpiry(text, now) !== null;
}

/**
 * Reverso del carné: la tabla de categorías (AM, A1, A2, B, C1, D…) con alguna
 * fecha, o la MRZ «DL» del carné argelino.
 */
export function licenseBackReadable(text: string): boolean {
    if (isLicenseMrz(text)) return true;
    const t = plain(text);
    const categories = new Set(t.match(/\b(AM|A1|A2|BE|C1E|C1|CE|D1E|D1|DE)\b/g) ?? []);
    return categories.size >= 4 && /\b\d{2}[.\/-]\d{2}[.\/-]\d{2,4}\b/.test(t);
}

/** Caducidad del carné (campo 4b): la fecha que va tras «4b» o, si no, la más lejana que aún no ha pasado. */
export function readLicenseExpiry(text: string, now = new Date()): string | null {
    const today = now.toISOString().slice(0, 10);
    const labelled = text.match(/4\s*b\.?\s*[:\-]?\s*(\d{2}[.\/-]\d{2}[.\/-]\d{4})/i);
    const fromLabel = labelled ? dates(labelled[1])[0] : undefined;
    if (fromLabel && fromLabel >= today) return fromLabel;
    const future = dates(text).filter(date => date >= today).sort();
    return future.length ? future[future.length - 1] : null;
}

/** País y caducidad del carné, de sus dos caras. */
export function detectLicense(frontText: string, backText: string, now = new Date()): DetectedLicense {
    const mrz = findMrz(backText);
    const fromMrz = mrz?.document_code.startsWith('D') && mrz.checks.expiry_date ? mrz.expiry_date : null;
    return {
        country: licenseCountry(frontText) ?? licenseCountry(backText),
        expires_at: readLicenseExpiry(frontText, now) ?? fromMrz,
    };
}
