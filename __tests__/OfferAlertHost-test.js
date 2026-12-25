import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AppState, Text as NativeText, Vibration } from 'react-native';

const mockNavigate = jest.fn();
const HERE = { coords: { latitude: 39.986, longitude: -0.051 } };
const mockState = { online: true, nearby: [], dismissed: [], location: HERE };
const mockApi = { miOferta: jest.fn(), rechazarOferta: jest.fn(), gananciaOferta: jest.fn(), rutaOferta: jest.fn() };
const mockFit = jest.fn();
const mockFindRecord = jest.fn();
const mockReload = { nearby: jest.fn(), current: jest.fn(), active: jest.fn() };
const mockToast = { info: jest.fn(), error: jest.fn() };

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));
jest.mock('@fleetbase/sdk', () => ({ Order: class {} }));
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ driver: { id: 'driver_1' }, isOnline: mockState.online }) }));
jest.mock('../src/contexts/LocationContext', () => ({ useLocation: () => ({ location: mockState.location }) }));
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
jest.mock('../src/utils/smayta-api', () => ({ smayta: mockApi, SmaytaApiError: class extends Error {} }));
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
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
jest.mock('../src/hooks/use-app-theme', () => () => ({ isDarkMode: false }));
jest.mock('react-native-maps', () => {
    const { forwardRef, useEffect, useImperativeHandle } = require('react');
    const { View } = require('react-native');
    const Map = forwardRef(({ children, onMapReady, ...props }, ref) => {
        useImperativeHandle(ref, () => ({ fitToCoordinates: mockFit }));
        useEffect(() => onMapReady?.(), []);
        return (
            <View {...props} testID='native-map'>
                {children}
            </View>
        );
    });
    const Polyline = () => null;
    return { __esModule: true, default: Map, Marker: View, Polyline };
});
jest.mock('../src/utils/smayta-order', () => ({
    cashToCollect: (o) => (o?.getAttribute?.('meta')?.smayta_payment === 'cash' ? { amount: 1500, currency: 'DZD' } : null),
    formatMoney: (a, c) => `${a} ${c}`,
}));
const mockVoice = { speak: jest.fn(), stopSpeaking: jest.fn() };
jest.mock('../src/utils/smayta-voice', () => mockVoice);
jest.mock('../src/utils/smayta-privacy', () => ({ useHiddenAmounts: () => mockState.hidden, toggleAmounts: () => (mockState.hidden = !mockState.hidden), MASK: '•••••' }));
// La pantalla de verdad, apuntando lo que recibe en cada pintado.
const mockShown = [];
jest.mock('../src/components/OfferAlert', () => {
    const actual = jest.requireActual('../src/components/OfferAlert');
    const Real = actual.default;
    const Spy = (props) => {
        mockShown.push(props);
        return <Real {...props} />;
    };
    return { ...actual, __esModule: true, default: Spy };
});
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
    return { Button, Spinner: View, Text: NativeText, XStack: View, YStack: View, getTokenValue: () => 20, useTheme: () => new Proxy({}, { get: () => ({ val: '#000' }) }) };
});

const { default: OfferAlertHost, OFFER_POLL_MS } = require('../src/components/OfferAlertHost');
const { Notifications } = require('react-native-notifications');
const { pointOf } = require('../src/utils/offer-route');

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
        Object.assign(mockState, { online: true, nearby: [], dismissed: [], location: HERE, hidden: false });
        mockApi.miOferta.mockResolvedValue(null);
        mockApi.rechazarOferta.mockResolvedValue(undefined);
        mockApi.gananciaOferta.mockResolvedValue(null);
        mockApi.rutaOferta.mockResolvedValue(null);
    });
    afterEach(() => jest.useRealTimers());

    const mount = async () => {
        let r;
        await ReactTestRenderer.act(async () => {
            r = ReactTestRenderer.create(<OfferAlertHost />);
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
        expect(shown).toContain('1 km to pickup');
        expect(shown).toContain('5.2 km trip');
        expect(shown).toContain('Cash payment: collect 1500 DZD on delivery');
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
        expect(mockNavigate).toHaveBeenCalledWith('DriverTaskTab', { screen: 'Order', params: { order: { id: 'order_x' } } });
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
            r.update(<OfferAlertHost />);
        });
        expect(text(r.root)).toContain('Trip nearby');
        await ReactTestRenderer.act(async () => {
            await byTestID(r.root, 'offer-accept').props.onPress();
        });
        expect(b.start).toHaveBeenCalledWith({ assign: 'driver_1' });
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

    it('silenciarla quita el sonido, la vibración y la voz, pero no para el tiempo ni quita la oferta', async () => {
        mockFindRecord.mockResolvedValue(mockOrder('order_x', { adhoc: false }));
        mockApi.miOferta.mockResolvedValueOnce({ id: 'trof_5', order_id: 'order_x', seconds_left: 20, seconds_total: 120 }).mockResolvedValue(null);
        const r = await mount();
        expect(mockVoice.speak).toHaveBeenCalledTimes(1);
        const said = mockVoice.speak.mock.calls[0][0];
        for (const part of ['Trip for you', '1 km to pickup', 'C/ Mayor 1, Castelló', 'Av. del Mar 20, Castelló', '1500 DZD', '20 seconds']) expect(said).toContain(part);

        await ReactTestRenderer.act(async () => byTestID(r.root, 'offer-mute').props.onPress());
        expect(mockVoice.stopSpeaking).toHaveBeenCalled();
        Notifications.postLocalNotification.mockClear();
        Vibration.vibrate.mockClear();
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(12_000);
        });
        // Ni en los últimos segundos vuelve a avisar, y el tiempo ha seguido bajando a la vista.
        expect(Notifications.postLocalNotification).not.toHaveBeenCalled();
        expect(Vibration.vibrate).not.toHaveBeenCalled();
        expect(text(r.root)).toContain('0:08');
        for (const id of ['offer-accept', 'offer-decline']) expect(byTestID(r.root, id).props.disabled).toBe(false);

        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(8500);
        });
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
        expect(mockToast.info).toHaveBeenCalled();
        // La silenció: tampoco se le lee que ha caducado.
        expect(mockVoice.speak).toHaveBeenCalledTimes(1);
    });

    it('si una oferta en exclusiva sustituye a la abierta, no se lee con los datos del viaje anterior', async () => {
        AppState.currentState = 'active';
        mockState.nearby = [mockOrder('order_a')];
        const r = await mount();
        expect(mockVoice.speak).toHaveBeenCalledTimes(1);
        let arrive;
        mockFindRecord.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
        mockApi.miOferta.mockResolvedValue({ id: 'trof_6', order_id: 'order_x', seconds_left: 90, seconds_total: 120 });
        mockVoice.stopSpeaking.mockClear();
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(15_500);
        });
        // La nueva ya está en pantalla, pero aún no se sabe adónde va: se calla la anterior y no se lee nada.
        expect(text(r.root)).toContain('Trip for you');
        expect(text(r.root)).not.toContain('C/ Mayor 1');
        expect(mockVoice.stopSpeaking).toHaveBeenCalled();
        expect(mockVoice.speak).toHaveBeenCalledTimes(1);

        await ReactTestRenderer.act(async () => arrive(mockOrder('order_x', { adhoc: false, 'payload.pickup': place('C/ Nueva 9, Castelló', 39.995, -0.051) })));
        expect(mockVoice.speak).toHaveBeenCalledTimes(2);
        expect(mockVoice.speak.mock.calls[1][0]).toContain('C/ Nueva 9');
    });

    it('al aceptar mientras se carga el viaje, no se lee ni vuelve a sonar', async () => {
        const waiting = [];
        mockFindRecord.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
        mockApi.miOferta.mockResolvedValue({ id: 'trof_7', order_id: 'order_x', seconds_left: 60, seconds_total: 120 });
        const r = await mount();
        const order = mockOrder('order_x', { adhoc: false });
        // Sin esperar: la respuesta sigue en marcha.
        await ReactTestRenderer.act(async () => void byTestID(r.root, 'offer-accept').props.onPress());
        expect(waiting).toHaveLength(2);
        Vibration.vibrate.mockClear();
        Notifications.postLocalNotification.mockClear();
        await ReactTestRenderer.act(async () => waiting[0](order));
        await ReactTestRenderer.act(async () => jest.advanceTimersByTime(12_000));
        expect(mockVoice.speak).not.toHaveBeenCalled();
        expect(Vibration.vibrate).not.toHaveBeenCalled();
        expect(Notifications.postLocalNotification).not.toHaveBeenCalled();
        await ReactTestRenderer.act(async () => waiting[1](order));
        expect(order.start).toHaveBeenCalled();
        expect(mockVoice.speak).not.toHaveBeenCalled();
    });

    it('al rechazar se calla en el acto, sin esperar al servidor, y no vuelve a sonar', async () => {
        mockFindRecord.mockResolvedValue(mockOrder('order_x', { adhoc: false }));
        mockApi.miOferta.mockResolvedValueOnce({ id: 'trof_8', order_id: 'order_x', seconds_left: 60, seconds_total: 120 }).mockResolvedValue(null);
        let answer;
        mockApi.rechazarOferta.mockReturnValue(new Promise((resolve) => (answer = resolve)));
        const r = await mount();
        expect(mockVoice.speak).toHaveBeenCalledTimes(1);
        for (const fn of [mockVoice.stopSpeaking, Vibration.vibrate, Vibration.cancel, Notifications.postLocalNotification]) fn.mockClear();
        await ReactTestRenderer.act(async () => void byTestID(r.root, 'offer-decline').props.onPress());
        expect(mockVoice.stopSpeaking).toHaveBeenCalled();
        expect(Vibration.cancel).toHaveBeenCalled();
        await ReactTestRenderer.act(async () => jest.advanceTimersByTime(12_000));
        expect(Vibration.vibrate).not.toHaveBeenCalled();
        expect(Notifications.postLocalNotification).not.toHaveBeenCalled();
        await ReactTestRenderer.act(async () => answer());
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
        expect(mockVoice.speak).toHaveBeenCalledTimes(1);
    });

    it('con los importes ocultos no lee en voz alta lo que cobra', async () => {
        mockState.hidden = true;
        mockState.nearby = [mockOrder('order_h')];
        await mount();
        expect(mockVoice.speak.mock.calls[0][0]).not.toContain('1500');
    });

    const ROUTE = {
        traffic: true,
        to_pickup: {
            distance_m: 2300,
            duration_s: 470,
            segments: [
                {
                    speed: 'normal',
                    points: [
                        [39.986, -0.051],
                        [39.99, -0.05],
                    ],
                },
                {
                    speed: 'slow',
                    points: [
                        [39.99, -0.05],
                        [39.995, -0.051],
                    ],
                },
            ],
        },
        trip: {
            distance_m: 8400,
            duration_s: 4000,
            segments: [
                {
                    speed: 'jam',
                    points: [
                        [39.995, -0.051],
                        [39.97, -0.02],
                    ],
                },
            ],
        },
    };
    const has = (r, id) => r.root.findAll((n) => n.props.testID === id).length > 0;

    it('enseña la tarifa, las deducciones, la ganancia estimada y la ruta en dos tramos, con el tráfico, pedidos una sola vez', async () => {
        mockState.nearby = [mockOrder('order_a')];
        mockApi.gananciaOferta.mockResolvedValue({ currency_code: 'dzd', fare: 1683, taxes: 283, price: 1400, commission_rate: 7.5, commission: 105, net: 1295 });
        mockApi.rutaOferta.mockResolvedValue(ROUTE);
        const r = await mount();
        const shown = text(r.root);
        expect(shown).toContain('Trip fare 1683 DZD');
        expect(shown).toContain('Taxes −283 DZD');
        expect(shown).toContain('Smayta commission (7.5%) −105 DZD');
        // Lo que queda es una estimación, y se dice.
        expect(shown).toContain('Estimated earnings 1295 DZD');
        expect(shown).toContain('This is an estimate');
        expect(shown).not.toContain('You earn');
        expect(shown).toContain('8 min · 2.3 km');
        expect(shown).toContain('1 h 7 min · 8.4 km');
        const { Polyline } = require('react-native-maps');
        expect(r.root.findAllByType(Polyline).map((l) => l.props.strokeColor)).toEqual(['#2563eb', '#f97316', '#dc2626']);
        expect(shown).toContain('Jam');

        // El reloj repinta, pero ni se vuelve a pedir ni se mueve el mapa que el conductor ha ampliado.
        const fits = mockFit.mock.calls.length;
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(5000);
        });
        expect(text(r.root)).toContain('0:25');
        expect(mockFit).toHaveBeenCalledTimes(fits);
        expect(mockApi.gananciaOferta.mock.calls).toEqual([['order_a']]);
        expect(mockApi.rutaOferta.mock.calls).toEqual([['order_a', { latitude: 39.986, longitude: -0.051 }]]);
    });

    it('si la posición llega después de la oferta, pide otra vez la ruta, ya con el tramo a la recogida', async () => {
        mockState.location = null;
        mockState.nearby = [mockOrder('order_a')];
        mockApi.gananciaOferta.mockResolvedValue({ currency_code: 'dzd', fare: 1683, taxes: 283, price: 1400, commission_rate: 10, commission: 140, net: 1260 });
        mockApi.rutaOferta.mockImplementation(async (_, position) => (position ? ROUTE : { ...ROUTE, to_pickup: null }));
        const r = await mount();
        expect(text(r.root)).toContain('1 h 7 min · 8.4 km');
        expect(text(r.root)).not.toContain('8 min · 2.3 km');

        mockState.location = HERE;
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(500);
        });
        expect(text(r.root)).toContain('8 min · 2.3 km');

        // Al moverse o perder el GPS no se vuelve a pedir.
        for (const location of [{ coords: { latitude: 39.99, longitude: -0.05 } }, null, HERE]) {
            mockState.location = location;
            await ReactTestRenderer.act(async () => {
                jest.advanceTimersByTime(500);
            });
        }
        expect(mockApi.rutaOferta.mock.calls).toEqual([
            ['order_a', null],
            ['order_a', { latitude: 39.986, longitude: -0.051 }],
        ]);
        expect(mockApi.gananciaOferta).toHaveBeenCalledTimes(1);
        expect(text(r.root)).toContain('8 min · 2.3 km');
    });

    it('si la oferta vuelve tras una exclusiva, una respuesta antigua no pisa la ruta nueva', async () => {
        const asked = [];
        mockApi.rutaOferta.mockImplementation((id, position) => new Promise((resolve) => asked.push({ id, position, resolve })));
        mockFindRecord.mockResolvedValue(mockOrder('order_x', { adhoc: false }));
        mockState.nearby = [mockOrder('order_a')];
        const r = await mount();

        AppState.currentState = 'active';
        // Llega una exclusiva con la primera ruta de A aún sin contestar.
        mockApi.miOferta.mockResolvedValueOnce({ id: 'trof_9', order_id: 'order_x', seconds_left: 60, seconds_total: 120 });
        await ReactTestRenderer.act(async () => {
            jest.advanceTimersByTime(OFFER_POLL_MS);
        });
        expect(text(r.root)).toContain('Trip for you');

        // El conductor se ha movido; la rechaza y vuelve A.
        mockState.location = { coords: { latitude: 39.99, longitude: -0.05 } };
        await ReactTestRenderer.act(async () => {
            await byTestID(r.root, 'offer-decline').props.onPress();
        });
        expect(text(r.root)).toContain('Trip nearby');
        const [first, , last] = asked;
        expect(asked.map((a) => a.id)).toEqual(['order_a', 'order_x', 'order_a']);
        expect(last.position).toEqual({ latitude: 39.99, longitude: -0.05 });

        await ReactTestRenderer.act(async () => last.resolve({ ...ROUTE, to_pickup: { ...ROUTE.to_pickup, distance_m: 100, duration_s: 60 } }));
        expect(text(r.root)).toContain('1 min · 100 m');
        await ReactTestRenderer.act(async () => first.resolve(ROUTE));
        expect(text(r.root)).toContain('1 min · 100 m');
        expect(text(r.root)).not.toContain('8 min · 2.3 km');
    });

    it('un lugar sin longitud o latitud no se dibuja en el mapa; el cero de verdad sí vale', async () => {
        const at = (...coordinates) => pointOf({ location: { type: 'Point', coordinates } });
        for (const missing of [null, undefined, '', ' ', false, true, [], 'x', NaN]) {
            expect(at(missing, 36)).toBeNull();
            expect(at(3, missing)).toBeNull();
        }
        expect(at(3)).toBeNull();
        expect(at(0, 36)).toEqual({ latitude: 36, longitude: 0 });
        expect(at(3, 0)).toEqual({ latitude: 0, longitude: 3 });
        expect(at('3.05', '36.7')).toEqual({ latitude: 36.7, longitude: 3.05 });

        mockState.location = null;
        mockState.nearby = [mockOrder('order_a', { 'payload.pickup': place('A', 36, null), 'payload.dropoff': place('B', '', 3) })];
        const r = await mount();
        expect(text(r.root)).toContain('Trip nearby');
        expect(r.root.findAll((n) => n.props.testID === 'native-map')).toHaveLength(0);
    });

    it('un viaje solo con paradas dice de dónde a dónde va y cuánto mide; sin entrega, la distancia sigue a la vista', async () => {
        const none = { 'payload.pickup': null, 'payload.dropoff': null };
        const waypoints = [place('Puerto 3, Castelló', 39.97, 0.01), place('Parada intermedia', 39.98, 0), place('Estación 1, Castelló', 39.99, -0.04)];
        mockState.nearby = [mockOrder('order_a', { ...none, 'payload.waypoints': waypoints })];
        let r = await mount();
        expect(text(r.root)).toMatch(/Pickup Puerto 3, Castelló.*5\.2 km trip Delivery Estación 1, Castelló/);
        expect(text(r.root)).not.toContain('Parada intermedia');
        expect(r.root.findAll((n) => n.props.testID === 'native-map').length).toBeGreaterThan(0);

        // Sin lugares conocidos: ni dirección ni mapa inventados, pero sí la distancia.
        for (const extra of [none, { ...none, 'payload.waypoints': [] }, { 'payload.dropoff': null }]) {
            await ReactTestRenderer.act(async () => r.unmount());
            mockState.nearby = [mockOrder('order_a', extra)];
            r = await mount();
            expect(text(r.root)).toContain('5.2 km trip');
            expect(text(r.root)).not.toContain('Delivery ');
            expect(byTestID(r.root, 'offer-accept')).toBeTruthy();
        }
    });

    it('con el mapa en grande siguen la cuenta atrás, la ganancia y los botones', async () => {
        mockState.nearby = [mockOrder('order_a')];
        mockApi.gananciaOferta.mockResolvedValue({ currency_code: 'dzd', fare: 1683, taxes: 283, price: 1400, commission_rate: 10, commission: 140, net: 1260 });
        mockApi.rutaOferta.mockResolvedValue(ROUTE);
        const r = await mount();
        await ReactTestRenderer.act(async () => {
            byTestID(r.root, 'offer-map-toggle').props.onPress();
        });
        const shown = text(r.root);
        expect(shown).toContain('Estimated earnings 1260 DZD');
        expect(shown).toContain('8 min · 2.3 km');
        expect(shown).not.toContain('C/ Mayor 1');
        expect(has(r, 'offer-countdown')).toBe(true);
        expect(has(r, 'offer-accept') && has(r, 'offer-decline') && has(r, 'offer-map-fit')).toBe(true);
        await ReactTestRenderer.act(async () => {
            byTestID(r.root, 'offer-map-toggle').props.onPress();
        });
        expect(text(r.root)).toContain('C/ Mayor 1');
    });

    it('dice cómo se paga: en efectivo con lo que cobra, o a través de Smayta; sin impuestos en la tarifa no pone un cero', async () => {
        mockState.nearby = [mockOrder('order_a', { meta: { smayta_payment: 'cash' } })];
        mockApi.gananciaOferta.mockResolvedValue({ currency_code: 'dzd', fare: 1400, taxes: 0, price: 1400, commission_rate: 10, commission: 140, net: 1260 });
        const cash = await mount();
        expect(text(cash.root)).toContain('Cash payment: collect 1500 DZD on delivery');
        expect(has(cash, 'offer-payment')).toBe(false);
        expect(text(cash.root)).toContain('Trip fare, before tax 1400 DZD');
        expect(has(cash, 'offer-taxes')).toBe(false);
        await ReactTestRenderer.act(async () => cash.unmount());

        // Solo se dice que está pagado si lo dice el pedido.
        const { tripPayment } = require('../src/utils/smayta-offer');
        const of = (meta) => tripPayment(mockOrder('x', { meta }));
        expect([of({ smayta_payment: 'cash' }), of({ smayta_payment: 'paid' }), of({ smayta_order_id: 'o' }), of({}), of(null)]).toEqual(['cash', 'paid', 'store', 'unknown', 'unknown']);
        const said = { paid: 'Paid through Smayta', store: 'Store order: Smayta pays you', none: 'Payment method not confirmed' };
        for (const [key, meta] of Object.entries({ paid: { smayta_payment: 'paid' }, store: { smayta_order_id: 'o' }, none: {} })) {
            mockState.nearby = [mockOrder(`order_${key}`, { meta })];
            const shown = await mount();
            expect(text(shown.root)).toContain(said[key]);
            await ReactTestRenderer.act(async () => shown.unmount());
        }
    });

    it('si fallan la ganancia y la ruta, la oferta sale y suena igual, sin importes', async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        mockState.nearby = [mockOrder('order_a')];
        mockApi.gananciaOferta.mockRejectedValue(new Error('red'));
        mockApi.rutaOferta.mockRejectedValue(new Error('red'));
        const r = await mount();
        const shown = text(r.root);
        expect(has(r, 'offer-earnings')).toBe(false);
        expect(shown).toContain('1 km to pickup');
        expect(shown).toContain('5.2 km trip');
        expect(shown).not.toContain('Working out the route');
        expect(has(r, 'offer-map')).toBe(true);
        expect(has(r, 'offer-map-legend')).toBe(false);
        expect(Vibration.vibrate).toHaveBeenCalled();
        expect(byTestID(r.root, 'offer-accept')).toBeTruthy();
    });

    it('deja libre la cámara del iPhone y, con el mapa bajo, encuadra con menos margen y sin la leyenda encima de los puntos', async () => {
        mockState.nearby = [mockOrder('order_a')];
        mockApi.rutaOferta.mockResolvedValue(ROUTE);
        const r = await mount();
        const node = (id) => r.root.findAll((n) => n.props.testID === id)[0];
        expect([node('offer-alert').props.pt, node('offer-alert').props.pb]).toEqual([69, 34]);
        const map = r.root.findAll((n) => n.props.initialRegion && n.props.onLayout)[0];
        const padding = async (height) => {
            await ReactTestRenderer.act(async () => map.props.onLayout({ nativeEvent: { layout: { height } } }));
            return mockFit.mock.calls.at(-1)[1].edgePadding;
        };
        expect(await padding(110)).toMatchObject({ top: 24, bottom: 22 });
        expect(has(r, 'offer-map-legend')).toBe(false);
        expect(await padding(320)).toMatchObject({ top: 64, bottom: 32 });
        expect(has(r, 'offer-map-legend')).toBe(true);
    });

    it('al cambiar de oferta no pinta ni una vez la ganancia, la ruta o el sitio de la anterior', async () => {
        for (const currency_code of ['eur', 'dzd']) {
            AppState.currentState = 'active';
            mockState.nearby = [mockOrder('order_a')];
            mockState.location = HERE;
            mockApi.gananciaOferta.mockResolvedValue({ currency_code, fare: 1683, taxes: 283, price: 1400, commission_rate: 10, commission: 140, net: 1260 });
            mockApi.rutaOferta.mockResolvedValue(ROUTE);
            const r = await mount();
            expect(mockShown.at(-1)).toMatchObject({ earnings: { net: 1260 }, route: ROUTE, driver: { latitude: 39.986 } });

            // La exclusiva llega con todo lo suyo aún pendiente y el conductor en otro sitio.
            mockShown.length = 0;
            const late = [];
            const pending = () => new Promise((resolve) => late.push(resolve));
            mockApi.gananciaOferta.mockImplementation(pending);
            mockApi.rutaOferta.mockImplementation(pending);
            mockFindRecord.mockImplementation(pending);
            mockState.location = null;
            mockApi.miOferta.mockResolvedValueOnce({ id: `trof_${currency_code}`, order_id: 'order_x', seconds_left: 60, seconds_total: 120 });
            await ReactTestRenderer.act(async () => {
                jest.advanceTimersByTime(OFFER_POLL_MS);
            });
            const next = mockShown.filter((p) => p.offer.orderId === 'order_x');
            expect(next.length).toBeGreaterThan(0);
            for (const p of next) expect(p).toMatchObject({ earnings: null, route: null, routeLoading: true, driver: null, details: null });
            await ReactTestRenderer.act(async () => r.unmount());
            mockApi.miOferta.mockResolvedValue(null);
        }
    });

    it('con los importes ocultos tapa la ganancia, también al lector de pantalla y con el mapa en grande, y deja enseñarla', async () => {
        mockState.hidden = true;
        mockState.nearby = [mockOrder('order_a', { meta: { smayta_payment: 'paid' } })];
        mockApi.gananciaOferta.mockResolvedValue({ currency_code: 'dzd', fare: 1683, taxes: 283, price: 1400, commission_rate: 10, commission: 140, net: 1260 });
        mockApi.rutaOferta.mockResolvedValue(ROUTE);
        const r = await mount();
        const all = () => `${text(r.root)} ${r.root.findAll((n) => typeof n.props.accessibilityLabel === 'string').map((n) => n.props.accessibilityLabel)}`;
        const amounts = /1683|283|1260|140 DZD/;
        expect(all()).not.toMatch(amounts);
        expect(all()).toContain('Estimated earnings: Amount hidden');
        const toggleMap = () => ReactTestRenderer.act(async () => void byTestID(r.root, 'offer-map-toggle').props.onPress());
        await toggleMap();
        expect(all()).toContain('Estimated earnings: Amount hidden');
        expect(all()).not.toMatch(amounts);
        await toggleMap();
        await ReactTestRenderer.act(async () => {
            byTestID(r.root, 'amounts-toggle').props.onPress();
            jest.advanceTimersByTime(500);
        });
        expect(all()).toContain('Estimated earnings: 1260 DZD');
        expect(has(r, 'amounts-toggle')).toBe(false);
    });

    it('sin coordenadas no hay mapa (ni uno inventado)', async () => {
        mockState.nearby = [mockOrder('order_a', { 'payload.pickup': null, 'payload.dropoff': { address: 'Calle sin punto' } })];
        const r = await mount();
        expect(text(r.root)).toContain('Calle sin punto');
        expect(has(r, 'offer-map')).toBe(false);
    });

    it('desconectado no sale nada', async () => {
        mockState.online = false;
        mockState.nearby = [mockOrder('order_a')];
        mockApi.miOferta.mockResolvedValue({ id: 'trof_3', order_id: 'order_x', seconds_left: 60 });
        const r = await mount();
        expect(r.root.findAll((n) => n.props.testID === 'offer-alert')).toHaveLength(0);
        expect(mockApi.miOferta).not.toHaveBeenCalled();
    });
});
