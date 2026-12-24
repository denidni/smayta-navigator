import moment from 'moment';
import { getLocale } from './localize';

const INTL_LOCALE: Record<string, string> = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };

/** Fecha en el idioma de la app. */
export const formatDay = (date: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(INTL_LOCALE[getLocale()] ?? 'es-ES', options).format(date);

/** Día y hora en el idioma de la app. */
export const formatDateTime = (date: Date) => formatDay(date, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Meses y días para el calendario de la lista de viajes, que trae solo los ingleses. */
export const calendarLocale = () => {
    const name = `smayta-${getLocale()}`;
    const config = {
        months: Array.from({ length: 12 }, (_, month) => formatDay(new Date(2026, month, 15), { month: 'long' })),
        // El 4 de enero de 2026 es domingo, el primer día para el calendario.
        weekdaysShort: Array.from({ length: 7 }, (_, day) => formatDay(new Date(2026, 0, 4 + day), { weekday: 'short' })),
    };
    // El calendario usa updateLocale, que busca en un fichero los idiomas que no conoce y eso cierra la app.
    if (!moment.locales().includes(name)) moment.defineLocale(name, { ...config });
    return { name, config };
};
