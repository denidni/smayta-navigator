import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Alert } from 'react-native';

const mockNavigate = jest.fn();
const mockState = { fresh: null, canCancel: false };
const mockSheet = {};
const mockScreen = { miViaje: jest.fn() };

jest.mock('@react-navigation/native', () => {
    const { useEffect } = require('react');
    return { useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }), useFocusEffect: (fn) => useEffect(fn, [fn]) };
});
jest.mock('@fleetbase/sdk', () => {
    const get = (o, path) => path.split('.').reduce((v, p) => v?.[p], o);
    class Resource {
        constructor(attrs) {
            this.attrs = attrs?.attrs ?? attrs;
            this.adapter = {};
        }
        get id() {
            return this.attrs?.id;
        }
        get isInProgress() {
            return this.attrs.status === 'started';
        }
        getAttribute(key, fallback) {
            return get(this.attrs, key) ?? fallback;
        }
        isAttributeFilled(key) {
            return !!this.getAttribute(key);
        }
        serialize() {
            return this.attrs;
        }
        getDistanceAndTime() {
            return Promise.resolve({});
        }
        updateActivity(input) {
            global.mockUpdateActivity(input);
            return Promise.resolve(new Resource({ ...this.attrs, status: input.activity.code === 'picked_up' ? 'started' : 'completed' }));
        }
    }
    return { Order: Resource, Place: Resource };
});
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ driver: { id: 'driver_1' } }) }));
jest.mock('../src/contexts/LocationContext', () => ({ useLocation: () => ({ location: {}, trackLocation: async () => mockState.fresh }) }));
jest.mock('../src/contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (k) => k }) }));
jest.mock('../src/contexts/OrderManagerContext', () => ({ useOrderManager: () => ({ updateStorageOrder: jest.fn(), setDimissedOrders: jest.fn() }) }));
jest.mock('../src/contexts/TempStoreContext', () => ({ useTempStore: () => ({ store: {}, removeValue: jest.fn() }) }));
jest.mock('../src/hooks/use-socket-cluster-client', () => () => ({ listen: async () => null }));
jest.mock('../src/hooks/use-storage', () => () => [null, jest.fn()]);
jest.mock('../src/hooks/use-app-theme', () => () => ({ isDarkMode: false }));
jest.mock('../src/hooks/use-order-resource', () => () => ({ trackerData: {} }));
jest.mock('../src/hooks/use-promise-with-loading', () => () => ({ runWithLoading: (p) => p, isLoading: () => false }));
jest.mock('../src/hooks/use-fleetbase', () => () => ({ adapter: {} }));
jest.mock('../src/components/OrderActivitySelect', () => {
    const { forwardRef } = require('react');
    return {
        __esModule: true,
        default: forwardRef(({ onChange }, _ref) => {
            mockSheet.choose = onChange;
            return null;
        }),
    };
});
for (const name of [
    'LiveOrderRoute',
    'PlaceCard',
    'OrderItems',
    'OrderTotal',
    'OrderWaypointList',
    'OrderPayloadEntities',
    'OrderDocumentFiles',
    'OrderCustomerCard',
    'OrderProgressBar',
    'OrderCommentThread',
    'OrderProofOfDelivery',
    'CurrentDestinationSelect',
    'LoadingOverlay',
    'DestinationChangedAlert',
    'Badge',
    'Spacer',
    'BackButton',
    'SafeSpinner',
    'SmaytaStopCard',
]) {
    jest.doMock(`../src/components/${name}`, () => ({ __esModule: true, default: () => null }));
}
jest.mock('../src/components/Content', () => ({ SectionHeader: () => null, SectionInfoLine: () => null, ActionContainer: ({ children }) => children }));
jest.mock('../src/components/SmaytaUi', () => ({ Card: ({ children }) => children, BigButton: () => null }));
jest.mock('../src/utils/smayta-api', () => ({ smayta: mockScreen, getSmaytaToken: () => 'tok' }));
jest.mock('../src/utils/smayta-order', () => ({
    cashToCollect: () => ({ amount: 962, currency: 'DZD' }),
    formatMoney: (a, c) => `${a} ${c}`,
    stopKind: () => 'dropoff',
    stopPhone: () => null,
    callPhone: jest.fn(),
    navigateTo: jest.fn(),
    scannedProof: () => null,
    consumeScan: jest.fn(),
}));
jest.mock('../src/utils/location', () => ({ restoreFleetbasePlace: (p) => p }));
jest.mock('../src/utils/format', () => ({ formatCurrency: String, formatMeters: (m) => `${(m / 1000).toFixed(1)} km`, formatDuration: String, smartHumanize: String }));
jest.mock('../src/utils/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../src/utils/localize', () => ({ getLocale: () => 'es', translate: (key, opts) => (opts ? `${key} ${Object.values(opts).join(' ')}` : key) }));
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: () => null }));
jest.mock('@react-native-community/blur', () => ({ BlurView: () => null }));
jest.mock('react-native-fast-image', () => () => null);
jest.mock('@gorhom/portal', () => ({ PortalHost: () => null }));
jest.mock('tamagui', () => {
    const { Pressable, Text, View } = require('react-native');
    const Button = ({ children, onPress, testID }) => (
        <Pressable onPress={onPress} testID={testID}>
            {children}
        </Pressable>
    );
    Button.Text = Text;
    Button.Icon = View;
    return { Button, Separator: View, Image: View, Stack: View, Text, XStack: View, YStack: View, useTheme: () => new Proxy({}, { get: () => ({ val: '#000' }) }) };
});

const OrderScreen = require('../src/screens/OrderScreen').default;

const point = (lat, lng) => ({ type: 'Point', coordinates: [lng, lat] });
const params = {
    order: {
        id: 'order_1',
        status: 'started',
        driver_assigned: { id: 'driver_1' },
        created_at: '2026-12-24T09:00:00.000Z',
        payload: {
            pickup: { id: 'place_a', street1: 'Rue A', city: 'Oran', location: point(36.7, 3.05) },
            dropoff: { id: 'place_b', street1: 'Rue B', city: 'Oran', location: point(36.76, 3.06) },
            current_waypoint: 'place_b',
        },
    },
};
const gps = (latitude, longitude) => ({ coords: { latitude, longitude, accuracy: 10 }, timestamp: new Date().toISOString() });
const finish = { code: 'completed', complete: true, status: 'Entregado' };
const mounted = [];
const render = async (current_waypoint = 'place_b', payload = {}) => {
    let r;
    await ReactTestRenderer.act(async () => {
        r = ReactTestRenderer.create(<OrderScreen route={{ params: { order: { ...params.order, payload: { ...params.order.payload, ...payload, current_waypoint } } } }} />);
    });
    mounted.push(r);
    return r;
};
const choose = (activity) => ReactTestRenderer.act(async () => mockSheet.choose(activity));
const answer = (alert, button) => ReactTestRenderer.act(async () => alert[2][button].onPress());

describe('terminar un viaje', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        global.mockUpdateActivity = jest.fn();
        mockScreen.miViaje.mockResolvedValue({ can_cancel: false });
        jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    });

    afterEach(async () => {
        await ReactTestRenderer.act(async () => mounted.splice(0).forEach((screen) => screen.unmount()));
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
    });

    it('lejos del destino pregunta, y si dice «aún no» no se cierra', async () => {
        mockState.fresh = gps(36.74, 3.06);
        await render();
        await choose(finish);
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        expect(Alert.alert.mock.calls[0].slice(0, 2)).toEqual(['Smayta.farTitle', 'Smayta.farText 2.2 km']);
        await answer(Alert.alert.mock.calls[0], 0);
        expect(global.mockUpdateActivity).not.toHaveBeenCalled();
    });

    it('si lo cierra igualmente, confirma el efectivo una vez y abre lo que ha ganado', async () => {
        mockState.fresh = gps(36.74, 3.06);
        await render();
        await choose(finish);
        await answer(Alert.alert.mock.calls[0], 1);
        expect(Alert.alert.mock.calls[1][0]).toBe('Smayta.cashConfirmTitle');
        await answer(Alert.alert.mock.calls[1], 1);
        expect(Alert.alert).toHaveBeenCalledTimes(2);
        expect(global.mockUpdateActivity).toHaveBeenCalledTimes(1);
        expect(mockNavigate).toHaveBeenCalledWith('SmaytaTripEnd', { orderId: 'order_1', pickup: 'Rue A, Oran', dropoff: 'Rue B, Oran' });
    });

    const [pickup, dropoff] = [params.order.payload.pickup, params.order.payload.dropoff];
    const middle = { id: 'place_m', location: point(36.73, 3.05) };
    it.each([
        ['la recogida', 'place_a', {}],
        ['la recogida, si solo hay paradas', 'place_a', { pickup: undefined, dropoff: undefined, waypoints: [pickup, dropoff] }],
        ['una parada intermedia', 'place_m', { pickup: undefined, dropoff: undefined, waypoints: [pickup, middle, dropoff] }],
    ])('completar %s no pregunta por el destino ni por el efectivo; cerrar el viaje desde ahí, sí', async (_, stop, payload) => {
        mockState.fresh = gps(36.6, 3.05);
        await render(stop, payload);
        await choose({ code: 'picked_up', complete: true, status: 'Recogido' });
        expect(Alert.alert).not.toHaveBeenCalled();
        expect(global.mockUpdateActivity).toHaveBeenCalledTimes(1);
        expect(mockNavigate).not.toHaveBeenCalledWith('SmaytaTripEnd', expect.anything());
        await render(stop, payload);
        await choose(finish);
        expect(Alert.alert.mock.calls[0][0]).toBe('Smayta.farTitle');
    });

    it('en la última parada sí pregunta, aunque el pedido solo tenga paradas', async () => {
        mockState.fresh = gps(36.76, 3.06);
        await render('place_b', { pickup: undefined, dropoff: undefined, waypoints: [pickup, dropoff] });
        await choose({ code: 'dropped_off', complete: true, status: 'Entregado' });
        expect(Alert.alert.mock.calls[0][0]).toBe('Smayta.cashConfirmTitle');
    });

    it('un doble toque abre un solo aviso y, tras «aún no», se puede volver a cerrar', async () => {
        mockState.fresh = gps(36.74, 3.06);
        await render();
        await ReactTestRenderer.act(async () => {
            mockSheet.choose(finish);
            mockSheet.choose(finish);
        });
        expect(Alert.alert).toHaveBeenCalledTimes(1);
        await answer(Alert.alert.mock.calls[0], 0);
        await choose(finish);
        expect(Alert.alert).toHaveBeenCalledTimes(2);
        await answer(Alert.alert.mock.calls[1], 1);
        await answer(Alert.alert.mock.calls[2], 1);
        expect(global.mockUpdateActivity).toHaveBeenCalledTimes(1);
    });

    it('está ocupado desde que lo cierra hasta que se abre el resumen, también mientras espera al GPS', async () => {
        const { isBusy } = require('../src/utils/smayta-busy');
        mockState.fresh = gps(36.7601, 3.06);
        await render();
        let waiting;
        await ReactTestRenderer.act(async () => {
            mockSheet.choose(finish);
            waiting = isBusy();
        });
        expect(waiting).toBe(true);
        await answer(Alert.alert.mock.calls[0], 0);
        expect(isBusy()).toBe(false);
        await choose(finish);
        let sending;
        global.mockUpdateActivity = jest.fn(() => (sending = isBusy()));
        await answer(Alert.alert.mock.calls[1], 1);
        expect(sending).toBe(true);
        expect(isBusy()).toBe(true);
        jest.advanceTimersByTime(1000);
        expect(isBusy()).toBe(false);
    });

    it('en el destino, o sin GPS, no pregunta por la distancia', async () => {
        for (const fresh of [gps(36.7601, 3.06), null]) {
            Alert.alert.mockClear();
            mockState.fresh = fresh;
            await render();
            await choose(finish);
            expect(Alert.alert.mock.calls.map((c) => c[0])).toEqual(['Smayta.cashConfirmTitle']);
        }
    });

    it('el botón de cancelar sale solo cuando Smayta lo permite', async () => {
        const buttons = (r) => r.root.findAll((n) => n.props.testID === 'trip-cancel' && typeof n.props.onPress === 'function');
        expect(buttons(await render())).toHaveLength(0);
        mockScreen.miViaje.mockResolvedValue({ can_cancel: true });
        // Con la carga recogida no, aunque el servidor aún no lo sepa.
        expect(buttons(await render('place_b'))).toHaveLength(0);
        const r = await render('place_a');
        await ReactTestRenderer.act(async () => buttons(r)[0].props.onPress());
        expect(mockNavigate).toHaveBeenCalledWith('SmaytaTripCancel', { orderId: 'order_1' });
    });

    it('recién aceptado, vuelve a preguntar hasta que Smayta sabe que el viaje es suyo', async () => {
        const buttons = (r) => r.root.findAll((n) => n.props.testID === 'trip-cancel' && typeof n.props.onPress === 'function');
        const later = (ms) => ReactTestRenderer.act(async () => jest.advanceTimersByTime(ms));
        mockScreen.miViaje.mockResolvedValueOnce(null).mockResolvedValueOnce({ state: 'offered', can_cancel: false }).mockResolvedValue({ state: 'assigned', can_cancel: true });
        const r = await render('place_a');
        expect(buttons(r)).toHaveLength(0);
        await later(2000);
        expect(buttons(r)).toHaveLength(0);
        await later(4000);
        expect(buttons(r).length).toBeGreaterThan(0);
        // Ya lo sabe: no sigue preguntando.
        await later(60000);
        expect(mockScreen.miViaje).toHaveBeenCalledTimes(3);
    });
});
