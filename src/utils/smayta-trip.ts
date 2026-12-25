/**
 * SmaytaGo: el final de un viaje visto desde el móvil del conductor.
 *
 * - ¿Está lejos del destino al cerrarlo? (aviso antes de terminar).
 * - Sus últimas posiciones, solo en la memoria de la app, para enviarlas a Smayta
 *   si cancela un viaje aceptado (docs/transporte.md del repo de Smayta).
 *   Si no cancela, no salen del móvil y se borran al cerrar la app.
 */

export type TripPosition = { lat: number; lng: number; accuracy: number | null; at: string };

/** A más de estos metros del destino se pregunta antes de cerrar el viaje. */
export const FAR_METERS = 300;
/** Una posición más vieja no dice dónde está ahora. */
const FRESH_MS = 3 * 60 * 1000;
/** Minutos de recorrido que se guardan y máximo de puntos (el mismo que acepta el servidor). */
const TRACE_MS = 15 * 60 * 1000;
const MAX_POSITIONS = 60;

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Hora de una posición del GPS: texto ISO o milisegundos, según el móvil. */
function timeOf(location: any, now: number): number {
    const raw = location?.timestamp;
    const time = typeof raw === 'number' ? raw : Date.parse(String(raw ?? ''));
    return Number.isFinite(time) && time > 0 ? Math.min(time, now) : now;
}

export function toPosition(location: any, now = Date.now()): TripPosition | null {
    const lat = finite(location?.coords?.latitude);
    const lng = finite(location?.coords?.longitude);
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
    const accuracy = finite(location.coords.accuracy);
    return { lat, lng, accuracy: accuracy !== null && accuracy >= 0 ? accuracy : null, at: new Date(timeOf(location, now)).toISOString() };
}

let trace: TripPosition[] = [];

export function rememberPosition(location: any, now = Date.now()) {
    const position = toPosition(location, now);
    if (!position) return;
    trace = [...trace.filter((p) => p.at !== position.at && now - Date.parse(p.at) <= TRACE_MS), position];
}

export const forgetPositions = () => {
    trace = [];
};

/** Las de los últimos 15 minutos; si hay muchas, repartidas por igual y siempre con la última. */
export function recentPositions(now = Date.now()): TripPosition[] {
    const recent = trace.filter((p) => now - Date.parse(p.at) <= TRACE_MS).sort((a, b) => a.at.localeCompare(b.at));
    if (recent.length <= MAX_POSITIONS) return recent;
    const step = (recent.length - 1) / (MAX_POSITIONS - 1);
    return Array.from({ length: MAX_POSITIONS }, (_, i) => recent[Math.round(i * step)]);
}

function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const rad = (d: number) => (d * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Una posición nueva en 4 segundos como mucho; si no, vale la última. */
export const freshLocation = async (trackLocation: any, last: any): Promise<any> => {
    let timer: ReturnType<typeof setTimeout>;
    const waited = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 4000);
    });
    const fresh = await Promise.race([Promise.resolve(trackLocation?.()).catch(() => null), waited]);
    clearTimeout(timer);
    return fresh ?? last;
};

const attr = (place: any, key: string) => (typeof place?.getAttribute === 'function' ? place.getAttribute(key) : place?.[key]);

/** Dónde acaba el viaje: la entrega o, si tiene varias paradas, la actual. */
export function endOfTrip(order: any, destination: any): any {
    const waypoints = order?.getAttribute?.('payload.waypoints') ?? [];
    return waypoints.length ? destination : (order?.getAttribute?.('payload.dropoff') ?? destination);
}

/** ¿Su parada actual es la última (la entrega o, si solo hay paradas, la última)? null si no se sabe. */
function atLastStop(order: any): boolean | null {
    const current = order?.getAttribute?.('payload.current_waypoint');
    const waypoints = order?.getAttribute?.('payload.waypoints') ?? [];
    const id = typeof current === 'string' ? current : attr(current, 'id');
    const last = attr(order?.getAttribute?.('payload.dropoff') ?? waypoints[waypoints.length - 1], 'id');
    return id && last ? id === last : null;
}

/** La carga ya está recogida: su parada actual es la entrega. */
export const headingToDropoff = (order: any): boolean => atLastStop(order) === true;

/**
 * ¿Este paso cierra el viaje? Completar la recogida o una parada intermedia solo
 * cierra esa parada; si ahí elige «completed», cierra el viaje entero y sí cuenta.
 */
export const endsTrip = (order: any, activity: any): boolean => !!activity?.complete && (activity.code === 'completed' || atLastStop(order) !== false);

const addressOf = (place: any): string | null => {
    const parts = ['street1', 'city'].map((key) => attr(place, key)).filter(Boolean);
    return parts.join(', ') || attr(place, 'address') || attr(place, 'name') || null;
};

/** Recogida y destino en texto, para el resumen del viaje. Con varias paradas, la primera y la última. */
export function tripStops(order: any): { pickup: string | null; dropoff: string | null } {
    const waypoints = order?.getAttribute?.('payload.waypoints') ?? [];
    return {
        pickup: addressOf(order?.getAttribute?.('payload.pickup') ?? waypoints[0]),
        dropoff: addressOf(order?.getAttribute?.('payload.dropoff') ?? waypoints[waypoints.length - 1]),
    };
}

/**
 * Metros hasta el destino si está claramente lejos; null si está cerca o si no
 * se sabe (sin GPS, posición vieja o destino sin punto en el mapa): sin datos no
 * se le molesta. La precisión del GPS cuenta a su favor.
 */
export function farFrom(location: any, place: any, now = Date.now()): number | null {
    const position = toPosition(location, now);
    const point = attr(place, 'location');
    const [lng, lat] = Array.isArray(point?.coordinates) ? point.coordinates.map(Number) : [];
    if (!position || !Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
    if (now - Date.parse(position.at) > FRESH_MS) return null;
    const meters = metersBetween(position, { lat, lng });
    return meters - (position.accuracy ?? 0) > FAR_METERS ? Math.round(meters) : null;
}
