import { getLocale } from './localize';

const INTL_LOCALE: Record<string, string> = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };

/** Fecha en el idioma de la app. */
export const formatDay = (date: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(INTL_LOCALE[getLocale()] ?? 'es-ES', options).format(date);
