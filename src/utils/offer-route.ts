/**
 * SmaytaGo: la ruta de una oferta en el mapa. La manda el servidor de Smayta
 * (`packages/api/src/modules/transporte/offer-route.ts`) en dos tramos: del
 * conductor a la recogida y de la recogida a la entrega.
 */
import { getLocale, translate } from './localize';

export type TrafficSpeed = 'normal' | 'slow' | 'jam';
export type MapPoint = { latitude: number; longitude: number };
export type RouteLeg = { distance_m: number; duration_s: number; segments: { speed: TrafficSpeed; points: [number, number][] }[] };
export type OfferRoute = {
    /** false: no se sabe el tráfico (los colores no lo indican). */
    traffic: boolean;
    to_pickup: RouteLeg | null;
    trip: RouteLeg;
};

/** Azul, naranja y rojo, como en Google Maps. */
export const TRAFFIC_COLORS: Record<TrafficSpeed, string> = { normal: '#2563eb', slow: '#f97316', jam: '#dc2626' };

const attr = (place: any, key: string) => (typeof place?.getAttribute === 'function' ? place.getAttribute(key) : place?.[key]);

/** El punto de un lugar, o null si no tiene (sin inventar uno por defecto, como hace `getCoordinates`). */
export function pointOf(place: any): MapPoint | null {
    const coordinates = attr(place, 'location')?.coordinates;
    if (!Array.isArray(coordinates)) return null;
    // Un dato que falta (null, '', false) no es un cero: `Number` lo convertiría en uno.
    const [longitude, latitude] = coordinates.map((c) => (typeof c === 'number' || (typeof c === 'string' && c.trim() !== '') ? Number(c) : NaN));
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (latitude === 0 && longitude === 0)) return null;
    return { latitude, longitude };
}

export const toMapPoints = (points: [number, number][]): MapPoint[] => points.map(([latitude, longitude]) => ({ latitude, longitude }));

/** Todos los puntos de la ruta, para encuadrarla. */
export function routePoints(route: OfferRoute | null): MapPoint[] {
    if (!route) return [];
    return [route.to_pickup, route.trip].flatMap((leg) => leg?.segments.flatMap((s) => toMapPoints(s.points)) ?? []);
}

const INTL_LOCALE = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };
export const formatNumber = (n: number, digits = 1) => new Intl.NumberFormat(INTL_LOCALE[getLocale()] ?? 'es-ES', { maximumFractionDigits: digits }).format(n);

/** «850 m» o «2,3 km», en el idioma de la app. */
export function formatDistance(meters: number): string {
    const rounded = Math.round(meters / 10) * 10;
    return rounded < 1000 ? translate('Smayta.offer.meters', { n: formatNumber(rounded, 0) }) : translate('Smayta.offer.km', { n: formatNumber(meters / 1000, meters < 100_000 ? 1 : 0) });
}

/** «8 min» o «1 h 5 min». Hacia arriba: mejor llegar antes de lo dicho. */
export function formatTripTime(seconds: number): string {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return minutes < 60 ? translate('Smayta.offer.minutes', { n: minutes }) : translate('Smayta.offer.hours', { h: Math.floor(minutes / 60), m: minutes % 60 });
}
