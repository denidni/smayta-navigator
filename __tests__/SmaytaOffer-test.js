const {
    OPEN_OFFER_SECONDS,
    exclusiveOffer,
    formatCountdown,
    isOpenOrder,
    nextOpenOffer,
    pickOffer,
    remainingFraction,
    secondsLeft,
    vibrationPattern,
} = require('../src/utils/smayta-offer');

const order = (attrs) => ({ id: attrs.id, getAttribute: (k) => attrs[k] });

describe('ofertas de viaje con cuenta atrás', () => {
    const now = 1_000_000;

    it('la exclusiva usa los segundos del servidor, no la hora del móvil', () => {
        const o = exclusiveOffer({ id: 'trof_1', order_id: 'order_1', seconds_left: 90, seconds_total: 120 }, now);
        expect(o).toEqual({ key: 'x:trof_1', kind: 'exclusive', orderId: 'order_1', offerId: 'trof_1', deadline: now + 90_000, total: 120 });
        expect(secondsLeft(o, now)).toBe(90);
        expect(secondsLeft(o, now + 89_001)).toBe(1);
        expect(secondsLeft(o, now + 95_000)).toBe(0);
        expect(remainingFraction(o, now)).toBeCloseTo(0.75);
        expect(exclusiveOffer({ id: 'trof_1', order_id: 'order_1', seconds_left: 0 }, now)).toBeNull();
        expect(exclusiveOffer(null, now)).toBeNull();
    });

    it('solo suenan los viajes abiertos sin coger que no han sonado ni se han rechazado', () => {
        const a = order({ id: 'order_a', adhoc: true, driver_assigned: null, status: 'dispatched' });
        const b = order({ id: 'order_b', adhoc: true, driver_assigned: null, status: 'dispatched' });
        const taken = order({ id: 'order_c', adhoc: true, driver_assigned: { id: 'x' }, status: 'dispatched' });
        const cancelled = order({ id: 'order_d', adhoc: true, driver_assigned: null, status: 'canceled' });
        expect(isOpenOrder(taken)).toBe(false);
        expect(isOpenOrder(cancelled)).toBe(false);
        expect(nextOpenOffer([taken, cancelled, a, b], new Set(), [], now)).toEqual(
            expect.objectContaining({ key: 'o:order_a', kind: 'open', offerId: null, deadline: now + OPEN_OFFER_SECONDS * 1000 })
        );
        expect(nextOpenOffer([a, b], new Set(['o:order_a']), [], now)?.orderId).toBe('order_b');
        expect(nextOpenOffer([a, b], new Set(['o:order_a']), ['order_b'], now)).toBeNull();
    });

    it('la exclusiva manda sobre la abierta y la abierta que suena no se reinicia', () => {
        const open = { key: 'o:order_a', kind: 'open', orderId: 'order_a', offerId: null, deadline: now + 20_000, total: 30 };
        const otherOpen = { ...open, key: 'o:order_b', deadline: now + 30_000 };
        const x = exclusiveOffer({ id: 'trof_1', order_id: 'order_1', seconds_left: 60, seconds_total: 120 }, now);
        expect(pickOffer(open, null, otherOpen, now)).toBe(open);
        expect(pickOffer(open, x, otherOpen, now)).toBe(x);
        // La misma exclusiva con el plazo corregido por el servidor.
        const corrected = exclusiveOffer({ id: 'trof_1', order_id: 'order_1', seconds_left: 50, seconds_total: 120 }, now);
        expect(pickOffer(x, corrected, null, now).deadline).toBe(now + 50_000);
        // La que sonaba caduca: pasa a la siguiente abierta.
        expect(pickOffer(open, null, otherOpen, now + 21_000)).toBe(otherOpen);
        expect(pickOffer(null, null, null, now)).toBeNull();
    });

    it('cuenta atrás y vibración', () => {
        expect(formatCountdown(105)).toBe('1:45');
        expect(formatCountdown(9)).toBe('0:09');
        expect(formatCountdown(-3)).toBe('0:00');
        expect(vibrationPattern(60)).not.toEqual(vibrationPattern(5));
    });
});
