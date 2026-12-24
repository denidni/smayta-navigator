import { endOfTrip, farFrom, forgetPositions, recentPositions, rememberPosition, toPosition } from '../src/utils/smayta-trip';
import { CANCEL_REASONS } from '../src/utils/smayta-api';

jest.mock('../src/utils/index', () => ({ config: (_, d) => d }));
jest.mock('../src/utils/storage', () => ({ getString: jest.fn(), setString: jest.fn(), remove: jest.fn() }));
jest.mock('../src/utils/localize', () => ({ getLocale: () => 'es' }));

const NOW = Date.parse('2026-12-24T10:00:00.000Z');
const at = (latitude, longitude, extra = {}) => ({ coords: { latitude, longitude, accuracy: 10, ...extra }, timestamp: new Date(NOW).toISOString() });
const place = (lat, lng) => ({ location: { type: 'Point', coordinates: [lng, lat] } });

describe('aviso de cerrar el viaje lejos del destino', () => {
    it('avisa a 1,1 km y no a 100 m', () => {
        expect(farFrom(at(39.99, -0.05), place(40.0, -0.05), NOW)).toBeCloseTo(1112, -1);
        expect(farFrom(at(39.9991, -0.05), place(40.0, -0.05), NOW)).toBeNull();
    });

    it('la mala precisión del GPS cuenta a favor del conductor', () => {
        expect(farFrom(at(39.996, -0.05), place(40.0, -0.05), NOW)).toBeGreaterThan(400);
        expect(farFrom(at(39.996, -0.05, { accuracy: 200 }), place(40.0, -0.05), NOW)).toBeNull();
    });

    it('sin datos no molesta: sin GPS, posición vieja o destino sin punto', () => {
        expect(farFrom({}, place(40, -0.05), NOW)).toBeNull();
        expect(farFrom(null, place(40, -0.05), NOW)).toBeNull();
        expect(farFrom({ ...at(39, -0.05), timestamp: new Date(NOW - 10 * 60000).toISOString() }, place(40, -0.05), NOW)).toBeNull();
        expect(farFrom(at(39, -0.05), { location: null }, NOW)).toBeNull();
        expect(farFrom(at(39, -0.05), place(0, 0), NOW)).toBeNull();
        expect(farFrom(at(39, -0.05), null, NOW)).toBeNull();
    });

    it('el final es la entrega, o la parada actual si hay varias', () => {
        const order = (attrs) => ({ getAttribute: (k) => attrs[k] });
        expect(endOfTrip(order({ 'payload.dropoff': 'entrega' }), 'actual')).toBe('entrega');
        expect(endOfTrip(order({ 'payload.dropoff': 'entrega', 'payload.waypoints': [1, 2] }), 'actual')).toBe('actual');
    });
});

describe('recorrido que se envía al cancelar', () => {
    beforeEach(forgetPositions);

    it('solo los últimos 15 minutos y 60 puntos como mucho, con la última', () => {
        for (let s = 0; s <= 1800; s += 5) rememberPosition({ ...at(39 + s / 1e6, -0.05), timestamp: NOW + s * 1000 }, NOW + s * 1000);
        const end = NOW + 1800 * 1000;
        const sent = recentPositions(end);
        expect(sent).toHaveLength(60);
        expect(Date.parse(sent[0].at)).toBeGreaterThanOrEqual(end - 15 * 60000);
        expect(sent[59].at).toBe(new Date(end).toISOString());
        forgetPositions();
        expect(recentPositions(end)).toEqual([]);
    });

    it('descarta lo que no es una posición y no acepta horas del futuro', () => {
        expect(toPosition({ coords: { latitude: 0, longitude: 0 } })).toBeNull();
        expect(toPosition({ coords: { latitude: '39', longitude: 1 } })).toBeNull();
        expect(toPosition({ ...at(39, 1), timestamp: NOW + 60000 }, NOW).at).toBe(new Date(NOW).toISOString());
    });
});

describe('textos en los cuatro idiomas', () => {
    const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));
    const load = (l) => {
        const s = require(`../translations/${l}.json`).Smayta;
        return Object.fromEntries(
            flat({ cancel: s.cancel, tripEnd: s.tripEnd, offer: s.offer, titles: s.titles, farTitle: s.farTitle, farText: s.farText, farNotYet: s.farNotYet, farFinish: s.farFinish })
        );
    };
    it('mismas claves y mismos huecos que en español, y un texto por motivo', () => {
        const es = load('es');
        const gaps = (t) => (t.match(/{{\w+}}/g) ?? []).sort();
        for (const lang of ['en', 'fr', 'ar']) {
            const other = load(lang);
            expect(Object.keys(other).sort()).toEqual(Object.keys(es).sort());
            for (const key of Object.keys(es)) expect([lang, key, gaps(other[key])]).toEqual([lang, key, gaps(es[key])]);
        }
        for (const reason of CANCEL_REASONS) expect(es[`cancel.reasons.${reason}`]).toBeTruthy();
    });
});
