import { dropoffBeforeComplete } from '../src/utils/smayta-order';

jest.mock('react-native-launch-navigator', () => ({}));
jest.mock('../src/utils/index', () => ({ config: jest.fn(), showActionSheet: jest.fn() }));
jest.mock('../src/utils/location', () => ({ getCoordinates: jest.fn() }));
jest.mock('../src/utils/localize', () => ({ getLocale: () => 'es', translate: (key) => key }));
jest.mock('../src/utils/storage', () => ({}));

const order = (payload) => ({ getAttribute: (key, fallback) => ({ 'payload.pickup': payload.pickup, 'payload.dropoff': payload.dropoff, 'payload.waypoints': payload.waypoints })[key] ?? fallback });
const pickup = { id: 'place_a' };
const dropoff = { id: 'place_b' };
const terminar = [{ code: 'completed', complete: true }];

describe('de la recogida a la entrega', () => {
    it('en la recogida, terminar pasa antes por la entrega', () => {
        expect(dropoffBeforeComplete(order({ pickup, dropoff }), pickup, terminar)).toBe(dropoff);
        expect(dropoffBeforeComplete(order({ pickup, dropoff }), pickup, terminar[0])).toBe(dropoff);
    });
    it('en la entrega se termina', () => {
        expect(dropoffBeforeComplete(order({ pickup, dropoff }), dropoff, terminar)).toBeNull();
        expect(dropoffBeforeComplete(order({ pickup, dropoff: { id: 'place_a' } }), pickup, terminar)).toBeNull();
    });
    it('si el flujo tiene más pasos o el viaje varias paradas, no se toca', () => {
        expect(dropoffBeforeComplete(order({ pickup, dropoff }), pickup, [{ code: 'enroute' }])).toBeNull();
        expect(dropoffBeforeComplete(order({ pickup, dropoff }), pickup, [])).toBeNull();
        expect(dropoffBeforeComplete(order({ pickup, dropoff, waypoints: [{ id: 'x' }] }), pickup, terminar)).toBeNull();
        expect(dropoffBeforeComplete(order({ pickup }), pickup, terminar)).toBeNull();
    });
});
