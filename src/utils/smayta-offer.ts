/**
 * SmaytaGo: ofertas de viaje con cuenta atrás, como en las apps de reparto grandes.
 *
 * Llegan de dos formas:
 * - **En exclusiva** (reparto por puntos de Smayta): el viaje se le asigna solo a
 *   este conductor, que tiene 2 minutos para empezarlo; si no, pasa al siguiente.
 *   El plazo lo da el servidor (`GET /store/transporte/transportista/oferta`), en
 *   segundos, para no depender de la hora del móvil.
 * - **Abierta** (todos los cercanos, `adhoc` de Fleetbase): el primero que la
 *   acepta se la queda. La alerta suena `OPEN_OFFER_SECONDS` segundos y después
 *   el viaje sigue en la lista de «Viajes» para quien lo quiera.
 */

export const OPEN_OFFER_SECONDS = 30;
/** Desde aquí la cuenta atrás se pinta en rojo y la vibración es más seguida. */
export const HURRY_SECONDS = 10;

export type OfferKind = 'exclusive' | 'open';

export type IncomingOffer = {
    /** Único por oferta: un viaje que vuelve a llegar en otra ronda es otra oferta. */
    key: string;
    kind: OfferKind;
    /** Id del viaje en Fleetbase (`order_…`). */
    orderId: string;
    /** Id de la oferta en Smayta (solo en exclusiva, para rechazarla). */
    offerId: string | null;
    /** Hora del móvil (ms) en la que caduca. */
    deadline: number;
    /** Segundos que dura entera (para dibujar el anillo). */
    total: number;
};

export type ServerOffer = { id: string; order_id: string; seconds_left: number; seconds_total?: number; round?: number };

/** La oferta en exclusiva del servidor, con el plazo pasado a la hora del móvil. */
export function exclusiveOffer(server: ServerOffer | null | undefined, now: number): IncomingOffer | null {
    if (!server || !server.id || !server.order_id) return null;
    const left = Number(server.seconds_left);
    if (!Number.isFinite(left) || left <= 0) return null;
    const total = Number(server.seconds_total) > 0 ? Number(server.seconds_total) : Math.max(left, 120);
    return { key: `x:${server.id}`, kind: 'exclusive', orderId: server.order_id, offerId: server.id, deadline: now + left * 1000, total };
}

const attr = (order: any, key: string) => (typeof order?.getAttribute === 'function' ? order.getAttribute(key) : order?.[key]);

/** ¿Es un viaje abierto a todos que nadie ha cogido todavía? */
export function isOpenOrder(order: any): boolean {
    if (!order) return false;
    const assigned = attr(order, 'driver_assigned');
    const status = attr(order, 'status');
    return attr(order, 'adhoc') === true && !assigned && !['canceled', 'completed', 'order_canceled'].includes(status);
}

/**
 * El primer viaje abierto que todavía no ha sonado ni ha rechazado. Los que ya
 * sonaron no vuelven a sonar (siguen en la lista de «Viajes»).
 */
export function nextOpenOffer(orders: any[], seen: Set<string>, dismissed: string[], now: number): IncomingOffer | null {
    for (const order of orders ?? []) {
        const id = attr(order, 'id');
        if (!id || !isOpenOrder(order)) continue;
        const key = `o:${id}`;
        if (seen.has(key) || dismissed.includes(id)) continue;
        return { key, kind: 'open', orderId: id, offerId: null, deadline: now + OPEN_OFFER_SECONDS * 1000, total: OPEN_OFFER_SECONDS };
    }
    return null;
}

/** Segundos enteros que quedan (nunca negativos). */
export function secondsLeft(offer: Pick<IncomingOffer, 'deadline'>, now: number): number {
    return Math.max(0, Math.ceil((offer.deadline - now) / 1000));
}

/** Parte que queda, de 1 (recién llegada) a 0 (caducada), para el anillo. */
export function remainingFraction(offer: Pick<IncomingOffer, 'deadline' | 'total'>, now: number): number {
    if (!offer.total) return 0;
    return Math.min(1, Math.max(0, (offer.deadline - now) / (offer.total * 1000)));
}

/** «1:45» o «0:09». */
export function formatCountdown(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Qué oferta enseñar: la exclusiva manda (es solo para él y cuenta en sus
 * puntos); si no hay, la abierta que esté sonando.
 */
export function pickOffer(current: IncomingOffer | null, exclusive: IncomingOffer | null, open: IncomingOffer | null, now: number): IncomingOffer | null {
    const alive = (o: IncomingOffer | null) => (o && secondsLeft(o, now) > 0 ? o : null);
    const x = alive(exclusive);
    if (x) {
        // La misma oferta: se queda con el plazo nuevo del servidor (corrige la hora).
        return current && current.key === x.key ? { ...current, deadline: x.deadline, total: x.total } : x;
    }
    if (alive(current)?.kind === 'open') return current;
    return alive(open);
}

/** Vibración: corta al llegar, más seguida en los últimos segundos (ms: espera, vibra, espera, vibra…). */
export function vibrationPattern(seconds: number): number[] {
    return seconds <= HURRY_SECONDS ? [0, 400, 200, 400, 200] : [0, 700, 600, 700, 1500];
}

/**
 * Cómo se paga el viaje, según lo que dice el pedido, sin suponer nada:
 * - `cash`: el cliente paga en efectivo (el importe, en `cashToCollect`, puede faltar).
 * - `paid`: el cliente ya lo pagó a Smayta.
 * - `store`: entrega de un pedido de una tienda; el viaje se lo paga Smayta al conductor.
 * - `unknown`: no lo dice.
 */
export type TripPayment = 'cash' | 'paid' | 'store' | 'unknown';

export function tripPayment(order: any): TripPayment {
    const meta = order?.getAttribute?.('meta') ?? {};
    if (meta?.smayta_payment === 'cash') return 'cash';
    if (meta?.smayta_payment === 'paid') return 'paid';
    return meta?.smayta_order_id ? 'store' : 'unknown';
}
