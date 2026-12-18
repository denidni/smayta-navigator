import { findMrz, type MrzResult } from './mrz';
import type { PhotoAssessment } from './identity-photo-quality';

/**
 * Resultado de la captura guiada de identidad, tal como lo enseña la app al
 * terminar y como lo ve Smayta en el panel. Cada comprobación dice solo lo que
 * de verdad se ha comprobado: `ok` (✓), `failed` (✗) o `unchecked` (—, lo
 * revisa una persona de Smayta).
 */
export type CheckState = 'ok' | 'failed' | 'unchecked';

export type IdentityTextField = { key: string; value: string; state: CheckState };

export type IdentityChecks = {
    liveness: CheckState;
    faceMatch: CheckState;
    holograms: CheckState;
    photoMatch: CheckState;
    documentType: CheckState;
    textFields: CheckState;
    imageQuality: CheckState;
    authenticity: CheckState;
    overall: CheckState;
};

const COUNTRIES = ['ESP', 'DZA', 'MAR', 'TUN', 'FRA', 'PRT', 'ITA', 'D', 'ROU', 'GBR', 'NLD', 'BEL', 'SEN', 'MLI'];

/** Nombre del país (clave de traducción) o el código tal cual si no lo conocemos. */
export function countryKey(code: string | null | undefined): string | null {
    if (!code) return null;
    const clean = code.replace(/</g, '');
    return COUNTRIES.includes(clean) ? `IdentityFlow.countries.${clean}` : null;
}

/** De todas las lecturas de la MRZ, la que más dígitos de control cumple. */
export function bestMrz(texts: (string | null | undefined)[], now?: Date): MrzResult | null {
    const score = (r: MrzResult) => Object.values(r.checks).filter(Boolean).length;
    return texts.reduce<MrzResult | null>((best, text) => {
        const found = text ? findMrz(text, now) : null;
        if (!found) return best;
        return !best || score(found) > score(best) ? found : best;
    }, null);
}

/** Tipo de documento según la MRZ: «IR» de España es el TIE, «ID» el DNI; «P» el pasaporte; «ID» de Argelia la CNI. */
export function documentTypeFromMrz(mrz: MrzResult | null): 'dni' | 'nie' | 'cni' | 'passport' | null {
    if (!mrz) return null;
    if (mrz.document_code.startsWith('P')) return 'passport';
    if (mrz.issuing_country === 'ESP') return mrz.document_code === 'IR' ? 'nie' : mrz.document_code.startsWith('I') ? 'dni' : null;
    if (mrz.issuing_country === 'DZA' && mrz.document_code.startsWith('I')) return 'cni';
    return null;
}

/** La MRZ se ve y se puede leer (para disparar la foto del reverso o del pasaporte). */
export function mrzReadable(text: string): boolean {
    const mrz = findMrz(text);
    return Boolean(mrz && mrz.checks.document_number && mrz.checks.birth_date && mrz.checks.expiry_date);
}

export function ageOn(birth: string | null, now = new Date()): number | null {
    if (!birth) return null;
    const [y, m, d] = birth.split('-').map(Number);
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    return age >= 0 && age < 130 ? age : null;
}

export function monthsUntil(date: string | null, now = new Date()): number | null {
    if (!date) return null;
    const [y, m, d] = date.split('-').map(Number);
    let months = (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth());
    if (d < now.getDate()) months--;
    return months;
}

/** Fecha AAAA-MM-DD como D/M/AA (como en el resultado del vídeo de referencia). */
export function shortDate(date: string | null): string {
    if (!date) return '—';
    const [y, m, d] = date.split('-');
    return `${Number(d)}/${Number(m)}/${y.slice(2)}`;
}

/** Número de acceso a la tarjeta (CAN): 6 cifras solas en una línea del anverso del DNI o del TIE. */
export function readCan(frontText: string | null | undefined): string | null {
    const lines = (frontText ?? '').split(/\r?\n/).map(line => line.replace(/\s/g, ''));
    return lines.find(line => /^\d{6}$/.test(line)) ?? null;
}

/** Clase de permiso del TIE (las líneas de «RESI Y TRABAJO», «TEMPORAL RENOVADA»…), si el OCR las ha leído. */
export function readPermitClass(frontText: string | null | undefined): string | null {
    const lines = (frontText ?? '').toUpperCase().split(/\r?\n/).map(line => line.trim());
    const found = lines.filter(line =>
        /^(RESI|RESID|TEMPORAL|LARGA DURACI|LARGA DURACION|AUT\.?\s*TRABAJ|ESTANCIA|ESTUDIOS|FAMILIAR|ARRAIGO|PERMANENTE|UE\b)/.test(line));
    return found.length ? found.join('\n') : null;
}

type ResultInput = {
    mrz: MrzResult | null;
    documentType: string;
    frontText?: string | null;
    assessments: (PhotoAssessment | undefined)[];
    liveness: boolean;
    now?: Date;
};

/** Los campos de la pestaña «Datos de texto», en el orden del resultado de referencia. */
export function textFields({ mrz, documentType, frontText, now = new Date() }: ResultInput): IdentityTextField[] {
    if (!mrz) return [];
    const spanishCard = mrz.issuing_country === 'ESP' && mrz.document_code.startsWith('I');
    const expired = mrz.expiry_date ? mrz.expiry_date < now.toISOString().slice(0, 10) : false;
    const months = monthsUntil(mrz.expiry_date, now);
    const age = ageOn(mrz.birth_date, now);
    const can = spanishCard ? readCan(frontText) : null;
    const permit = documentType === 'nie' ? readPermitClass(frontText) : null;
    const field = (key: string, value: string | null | undefined, state: CheckState = 'unchecked'): IdentityTextField[] =>
        value ? [{ key, value, state }] : [];
    return [
        ...field('issuingCode', mrz.issuing_country),
        // En el DNI y el TIE el número del documento es el número de soporte.
        ...field(spanishCard ? 'supportNumber' : 'documentNumber', mrz.document_number, mrz.checks.document_number ? 'ok' : 'failed'),
        ...field('expiryDate', mrz.expiry_date ? shortDate(mrz.expiry_date) : null, mrz.checks.expiry_date && !expired ? 'ok' : 'failed'),
        ...field('birthDate', mrz.birth_date ? shortDate(mrz.birth_date) : null, mrz.checks.birth_date ? 'ok' : 'failed'),
        ...field('personalNumber', mrz.personal_number),
        ...field('surname', mrz.surname),
        ...field('givenNames', mrz.given_names),
        ...field('nationalityCode', mrz.nationality),
        ...field('sex', mrz.sex),
        ...field('issuingState', mrz.issuing_country),
        ...field('permitClass', permit),
        ...field('cardAccessNumber', can),
        ...field('age', age === null ? null : String(age)),
        ...field('monthsToExpiry', months === null ? null : String(months), months !== null && months >= 0 ? 'ok' : 'failed'),
    ];
}

const expectedCode = (documentType: string) => documentType === 'passport' ? /^P/ : /^[IAC]/;

export function identityChecks({ mrz, documentType, assessments, liveness, now = new Date() }: ResultInput): IdentityChecks {
    const expired = mrz?.expiry_date ? mrz.expiry_date < now.toISOString().slice(0, 10) : false;
    const textFieldsState: CheckState = !mrz ? 'unchecked' : mrz.valid && !expired ? 'ok' : 'failed';
    const documentTypeState: CheckState = !mrz ? 'unchecked' : expectedCode(documentType).test(mrz.document_code) ? 'ok' : 'failed';
    const known = assessments.filter((a): a is PhotoAssessment => Boolean(a) && a !== 'unchecked');
    const imageQuality: CheckState = known.length !== assessments.length ? 'unchecked' : known.every(a => a === 'clear') ? 'ok' : 'failed';
    const checks = {
        liveness: (liveness ? 'ok' : 'failed') as CheckState,
        // Sin comparación automática de la cara ni detección de hologramas: lo mira una persona (docs/identidad.md).
        faceMatch: 'unchecked' as CheckState,
        holograms: 'unchecked' as CheckState,
        photoMatch: 'unchecked' as CheckState,
        documentType: documentTypeState,
        textFields: textFieldsState,
        imageQuality,
        authenticity: 'unchecked' as CheckState,
    };
    const states = [checks.liveness, checks.documentType, checks.textFields, checks.imageQuality];
    const overall: CheckState = states.includes('failed') ? 'failed' : states.every(s => s === 'ok') ? 'ok' : 'unchecked';
    return { ...checks, overall };
}
