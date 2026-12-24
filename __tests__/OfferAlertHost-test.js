import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Keyboard, Text as NativeText, Vibration } from 'react-native';

const mockNavigate = jest.fn();
const mockState = { online: true, nearby: [], dismissed: [] };
const mockApi = { miOferta: jest.fn(), rechazarOferta: jest.fn(), efectivo: jest.fn() };
const mockFindRecord = jest.fn();
const mockReload = { nearby: jest.fn(), current: jest.fn(), active: jest.fn() };
const mockToast = { info: jest.fn(), error: jest.fn() };

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }), useFocusEffect: () => {} }));
jest.mock('@gorhom/portal', () => ({ Portal: ({ children }) => children }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }) => children }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@fleetbase/sdk', () => ({ Order: class {} }));
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ driver: { id: 'driver_1' }, isOnline: mockState.online }) }));
jest.mock('../src/contexts/LocationContext', () => ({ useLocation: () => ({ location: { coords: { latitude: 39.986, longitude: -0.051 } } }) }));
jest.mock('../src/contexts/NotificationContext', () => ({ useNotification: () => ({ addNotificationListener: jest.fn(), removeNotificationListener: jest.fn() }) }));
jest.mock('../src/contexts/OrderManagerContext', () => ({
    useOrderManager: () => ({
        nearbyOrders: mockState.nearby,
        dismissedOrders: mockState.dismissed,
        setDimissedOrders: (fn) => (mockState.dismissed = fn(mockState.dismissed)),
        reloadNearbyOrders: mockReload.nearby,
        reloadCurrentOrders: mockReload.current,
        reloadActiveOrders: mockReload.active,
    }),
}));
jest.mock('../src/hooks/use-fleetbase', () => () => ({ fleetbase: { orders: { findRecord: mockFindRecord } }, adapter: {} }));
jest.mock('../src/utils/smayta-api', () => ({ smayta: mockApi, getSmaytaToken: () => 'token', SmaytaApiError: class extends Error {} }));
jest.mock('../src/utils/toast', () => ({ toast: mockToast }));
jest.mock('../src/utils/localize', () => {
    const en = require('../translations/en.json');
    return {
        translate: (key, opts = {}) => {
            const raw = key.split('.').reduce((v, p) => v?.[p], en) ?? key;
            return typeof raw === 'string' ? raw.replace(/{{(\w+)}}/g, (_, k) => String(opts[k])) : key;
        },
        getLocale: () => 'en',
    };
});
jest.mock('../src/utils/location', () => ({
    // Distancia en línea recta (metros) entre [lat, lng] y un lugar con punto GeoJSON.
    getDistance: ([lat, lng], placeObj) => {
        const [lng2, lat2] = placeObj.location.coordinates;
        const rad = (d) => (d * Math.PI) / 180;
        const a = Math.sin(rad(lat2 - lat) / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng) / 2) ** 2;
        return 2 * 6371000 * Math.asin(Math.sqrt(a));
    },
}));
jest.mock('../src/utils/format', () => ({ formatMeters: (m) => `${(m / 1000).toFixed(1)} km` }));
jest.mock('../src/utils/smayta-order', () => ({
    cashToCollect: (o) => (o?.getAttribute?.('meta')?.smayta_payment === 'cash' ? { amount: 1500, currency: 'DZD' } : null),
    formatMoney: (a, c) => `${a} ${c}`,
}));
jest.mock('../src/components/SmaytaUi', () => ({ smaytaErrorMessage: () => 'error' }));
jest.mock('react-native-notifications', () => ({
    Notifications: { setNotificationChannel: jest.fn(), postLocalNotification: jest.fn(), cancelLocalNotification: jest.fn(), ios: { removeDeliveredNotifications: jest.fn() } },
}));
jest.mock('react-native-svg', () => {
    const { View } = require('react-native');
    return { __esModule: true, default: View, Circle: View };
});
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: () => null }));
jest.mock('tamagui', () => {
    const { Pressable, Text: NativeText, View } = require('react-native');
    const Button = ({ children, onPress, disabled, testID }) => (
        <Pressable onPress={onPress} disabled={disabled} testID={testID}>
            {children}
        </Pressable>
    );
    Button.Text = NativeText;
    Button.Icon = View;
    return { Button, Spinner: View, Text: NativeText, XStack: View, YStack: View, useTheme: () => new Proxy({}, { get: () => ({ val: '#000' }) }) };
});

const OfferAlertHost = require('../src/components/OfferAlertHost').default;
const { Notifications } = require('react-native-notifications');

const place = (address, latitude, longitude) => ({ address, location: { type: 'Point', coordinates: [longitude, latitude] } });
const mockOrder = (id, extra = {}) => {
    const attrs = {
        id,
        adhoc: true,
        driver_assigned: null,
        status: 'dispatched',
        distance: 5200,
        meta: { smayta_payment: 'cash' },
        'payload.pickup': place('C/ Mayor 1, Castelló', 39.995, -0.051),
        'payload.dropoff': place('Av. del Mar 20, Castelló', 39.97, -0.02),
        ...extra,
    };
    return { id, getAttribute: (k) => attrs[k], start: jest.fn(async () => ({ serialize: () => ({ id }) })), serialize: () => ({ id }) };
};

const noBalance = { blocked: false, deposits: [], prepaid: { blocked: true, balance: 76, min_balance: 100, currency_code: 'dzd' } };

const text = (root) =>
    root
        .findAllByType(NativeText)
        .map((n) => n.props.children)
        .flat(Infinity)
        .join(' ');
const byTestID = (root, id) => root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0];

describe('oferta de viaje a pantalla completa', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
        jest.spyOn(Vibration, 'cancel').mockImplementation(() => {});
        Object.assign(mockState, { online: true, nearby: [], dismissed: [] });
        mockApi.miOferta.mockResolvedValue(null);
        mockApi.rechazarOferta.mockResolvedValue(undefined);
        mockApi.efectivo.mockResolvedValue({ blocked: false, deposits: [], prepaid: null });
    });
    afterEach(() => jest.useRealTimers());

    const mount = async () => {
        let r;
        await ReactTestRenderer.act(async () => {
            r = ReactTestRenderer.create(<OfferAlertHost navigation={{ navigate: mockNavigate }} />);
        });
        for (let i = 0; i < 3; i++) {
            await ReactTestRenderer.act(async () => {
                await Promise.resolve();
            });
        }
        return r;
    };

    it('la oferta en exclusiva sale con la cuenta atrás del servidor, suena, vibra y se puede rechazar', async () => {
        const order = mockOrder('order_x', { adhoc: false, driver_assigned: { id: 'driver_1' } });
        mockFindRecord.mockResolvedValue(order);
        mockApi.miOferta.mockResolvedValue({ id: 'trof_1', order_id: 'order_x', seconds_left: 95, seconds_total: 120, round: 1 });
        const r = await mount();

        const shown = text(r.root);
        expect(shown).toContain('Trip for you');
        expect(shown).toContain('1:35');
        expect(shown).toContain('C/ Mayor 1, Castelló');
        expect(shown).toContain('Av. del Mar 20, Castelló');
        expect(shown).toContain('1.0 km to pickup');
        expect(shown).toContain('5.2 km trip');
        expect(shown).toContain('Collect 1500 DZD in cash on delivery');
        expect(shown).toContain('counts in your acceptance rate');
        expect(Vibration.vibrate).toHaveBeenCalledWith(expect.any(Array), true);
        expect(Notifications.postLocalNotification).toHaveBeenCalledWith(expect.objectContaining({ sound: 'smayta_oferta.wav', smayta_offer: 'x:trof_1' }), expect.any(Number));

        // Baja cada segundo.
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(5000);
        });
        expect(text(r.root)).toContain('1:30');

        await ReactTestRenderer.act(async () => {
            await byTestID(r.root, 'offer-decline').props.onPress();
        });
        expect(mockApi.rechazarOferta).toHaveBeenCalledWith('trof_1');
        expect(Vibration.cancel).toHaveBeenCalled();
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
    });

    it('aceptar en exclusiva empieza el viaje y abre su pantalla', async () => {
        const order = mockOrder('order_x', { adhoc: false, driver_assigned: { id: 'driver_1' } });
        mockFindRecord.mockResolvedValue(order);
        mockApi.miOferta.mockResolvedValue({ id: 'trof_2', order_id: 'order_x', seconds_left: 60, seconds_total: 120 });
        const r = await mount();
        await ReactTestRenderer.act(async () => {
            await byTestID(r.root, 'offer-accept').props.onPress();
        });
        expect(order.start).toHaveBeenCalledWith();
        expect(mockNavigate).toHaveBeenCalledWith('DriverTaskTab', { screen: 'Order', initial: false, params: { order: { id: 'order_x' } } });
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
    });

    it('un viaje abierto suena 30 segundos, se lo asigna al aceptarlo y, si caduca, sigue en la lista sin volver a sonar', async () => {
        const a = mockOrder('order_a');
        mockState.nearby = [a];
        const r = await mount();
        expect(text(r.root)).toContain('Trip nearby');
        expect(text(r.root)).toContain('0:30');

        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(31_000);
        });
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
        expect(Vibration.cancel).toHaveBeenCalled();
        // No vuelve a sonar el mismo.
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(2000);
        });
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);

        // Uno nuevo sí, y al aceptarlo se lo asigna.
        const b = mockOrder('order_b');
        mockState.nearby = [a, b];
        await ReactTestRenderer.act(async () => {
            r.update(<OfferAlertHost navigation={{ navigate: mockNavigate }} />);
        });
        expect(text(r.root)).toContain('Trip nearby');
        await ReactTestRenderer.act(async () => {
            await byTestID(r.root, 'offer-accept').props.onPress();
        });
        expect(b.start).toHaveBeenCalledWith({ assign: 'driver_1' });
    });

    it('si se queda sin saldo con la oferta delante, no puede aceptarla y se le dice cuánto le falta', async () => {
        const order = mockOrder('order_y');
        mockState.nearby = [order];
        const r = await mount();
        mockApi.efectivo.mockResolvedValue(noBalance);
        await ReactTestRenderer.act(async () => {
            await byTestID(r.root, 'offer-accept').props.onPress();
        });
        expect(order.start).not.toHaveBeenCalled();
        expect(mockToast.error).toHaveBeenCalledWith(expect.stringContaining('24 DZD'));
    });

    it('sin saldo, la oferta que ya tenía no sale ni suena', async () => {
        mockState.nearby = [mockOrder('order_y')];
        mockApi.efectivo.mockResolvedValue(noBalance);
        const r = await mount();
        expect(byTestID(r.root, 'offer-accept')).toBeUndefined();
        expect(Vibration.vibrate).not.toHaveBeenCalled();
    });

    it('si se queda sin saldo y llega otra lista, la oferta que sonaba se quita y la nueva no sale', async () => {
        mockState.nearby = [mockOrder('order_y')];
        const r = await mount();
        expect(byTestID(r.root, 'offer-accept')).toBeDefined();
        mockApi.efectivo.mockResolvedValue(noBalance);
        mockState.nearby = [mockOrder('order_y'), mockOrder('order_z')];
        await ReactTestRenderer.act(async () => {
            r.update(<OfferAlertHost navigation={{ navigate: mockNavigate }} />);
        });
        for (let i = 0; i < 3; i++) {
            await ReactTestRenderer.act(async () => {
                jest.advanceTimersByTime(300);
            });
        }
        expect(byTestID(r.root, 'offer-accept')).toBeUndefined();
    });

    it('si no se puede preguntar a Smayta, el conductor puede aceptar', async () => {
        const order = mockOrder('order_y');
        mockState.nearby = [order];
        mockApi.efectivo.mockRejectedValue(new Error('sin red'));
        const r = await mount();
        await ReactTestRenderer.act(async () => {
            await byTestID(r.root, 'offer-accept').props.onPress();
        });
        expect(order.start).toHaveBeenCalledWith({ assign: 'driver_1' });
    });

    it('si se acaba el tiempo de la exclusiva, avisa de que pasó a otro conductor y deja de sonar', async () => {
        mockFindRecord.mockResolvedValue(mockOrder('order_x', { adhoc: false }));
        mockApi.miOferta.mockResolvedValueOnce({ id: 'trof_4', order_id: 'order_x', seconds_left: 3, seconds_total: 120 }).mockResolvedValue(null);
        const r = await mount();
        expect(text(r.root)).toContain('0:03');
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(3500);
        });
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
        expect(mockToast.info).toHaveBeenCalledWith("Time's up: the trip has gone to another driver.");
        expect(Vibration.cancel).toHaveBeenCalled();
    });

    it('desconectado no sale nada', async () => {
        mockState.online = false;
        mockState.nearby = [mockOrder('order_a')];
        mockApi.miOferta.mockResolvedValue({ id: 'trof_3', order_id: 'order_x', seconds_left: 60 });
        const r = await mount();
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
        expect(mockApi.miOferta).not.toHaveBeenCalled();
    });

    it('mientras cierra otro viaje sale un aviso pequeño con el tiempo y se abre al tocarlo o al acabar', async () => {
        const { startBusy } = require('../src/utils/smayta-busy');
        const full = () => r.root.findAll((n) => n.props.testID === 'offer-alert').length > 0;
        mockFindRecord.mockResolvedValue(mockOrder('order_x', { adhoc: false }));
        mockApi.miOferta.mockResolvedValue({ id: 'trof_b1', order_id: 'order_x', seconds_left: 95, seconds_total: 120 });
        let release;
        await ReactTestRenderer.act(async () => {
            release = startBusy('proof');
        });
        const r = await mount();
        expect(full()).toBe(false);
        expect(text(r.root)).toContain('Trip for you');
        expect(text(r.root)).toContain('1:35');
        expect(Vibration.vibrate).toHaveBeenCalled();

        await ReactTestRenderer.act(async () => {
            byTestID(r.root, 'offer-banner-open').props.onPress();
        });
        expect(full()).toBe(true);
        await ReactTestRenderer.act(async () => release());
        expect(full()).toBe(true);
    });

    it('con el teclado abierto no tapa lo que escribe; al cerrarlo sale entera', async () => {
        const keyboard = {};
        const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation((event, listener) => {
            keyboard[event] = listener;
            return { remove: jest.fn() };
        });
        const full = () => r.root.findAll((n) => n.props.testID === 'offer-alert').length > 0;
        const r = await mount();
        await ReactTestRenderer.act(async () => keyboard.keyboardDidShow());
        mockState.nearby = [mockOrder('order_k')];
        await ReactTestRenderer.act(async () => {
            r.update(<OfferAlertHost />);
        });
        expect(full()).toBe(false);
        expect(text(r.root)).toContain('Trip nearby');
        await ReactTestRenderer.act(async () => keyboard.keyboardDidHide());
        expect(full()).toBe(true);
        spy.mockRestore();
    });
});
