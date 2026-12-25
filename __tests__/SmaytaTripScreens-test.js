import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text as NativeText } from 'react-native';

const mockPopToTop = jest.fn();
const mockApi = { miViaje: jest.fn(), cancelarViaje: jest.fn(), contestarCancelacion: jest.fn() };
const mockFix = () => ({ coords: { latitude: 36.75, longitude: 3.06, accuracy: 8 }, timestamp: Date.now() });
const mockTrack = jest.fn();
const mockSession = { token: 'tok' };
const mockToast = { success: jest.fn(), error: jest.fn() };

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ popToTop: mockPopToTop }), useFocusEffect: () => {} }));
jest.mock('../src/contexts/LocationContext', () => ({ useLocation: () => ({ location: mockFix(), trackLocation: () => mockTrack() }) }));
jest.mock('../src/contexts/OrderManagerContext', () => ({ useOrderManager: () => ({}) }));
jest.mock('../src/utils/smayta-api', () => ({
    smayta: mockApi,
    getSmaytaToken: () => mockSession.token,
    CANCEL_REASONS: ['customer_absent', 'customer_asked', 'other'],
    SmaytaApiError: class extends Error {},
}));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: (a, c) => `${a} ${c}` }));
jest.mock('../src/utils/toast', () => ({ toast: mockToast }));
jest.mock('../src/utils/localize', () => {
    const en = require('../translations/en.json');
    return {
        translate: (key, opts = {}) => (key.split('.').reduce((v, p) => v?.[p], en) ?? key).replace(/{{(\w+)}}/g, (_, k) => String(opts[k])),
        getLocale: () => 'en',
    };
});
jest.mock('../src/components/SmaytaUi', () => {
    const { Pressable, Text, View } = require('react-native');
    const label = (title) => <Text>{title}</Text>;
    return {
        Card: View,
        Field: () => null,
        smaytaErrorMessage: () => 'error',
        BigButton: ({ title, onPress, disabled }) => (
            <Pressable testID={title} onPress={onPress} disabled={disabled}>
                {label(title)}
            </Pressable>
        ),
        Chips: ({ options, onChange }) =>
            options.map((o) => (
                <Pressable key={o.value} testID={`chip-${o.value}`} onPress={() => onChange(o.value)}>
                    {label(o.label)}
                </Pressable>
            )),
    };
});
jest.mock('tamagui', () => {
    const { Pressable, Text, View } = require('react-native');
    const Button = ({ children, ...props }) => <Pressable {...props}>{children}</Pressable>;
    Button.Text = Text;
    return { Button, Spinner: View, Text, XStack: View, YStack: View };
});

const { forgetPositions, rememberPosition } = require('../src/utils/smayta-trip');
const TripEnd = require('../src/screens/SmaytaTripEndScreen').default;
const TripCancel = require('../src/screens/SmaytaTripCancelScreen').default;

const text = (root) =>
    root
        .findAllByType(NativeText)
        .map((n) => n.props.children)
        .flat(Infinity)
        .join(' ');
const press = (root, id, index = 0) =>
    ReactTestRenderer.act(async () => {
        await root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function' && !n.props.disabled)[index].props.onPress();
    });
const render = async (element) => {
    let r;
    await ReactTestRenderer.act(async () => {
        r = ReactTestRenderer.create(element);
    });
    return r;
};
const route = { params: { orderId: 'order_1' } };

describe('fin del viaje', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
    });
    afterEach(() => {
        mockSession.token = 'tok';
        jest.useRealTimers();
    });

    it('espera a que Smayta haga la cuenta y enseña el neto, la comisión y el efectivo', async () => {
        mockApi.miViaje.mockResolvedValueOnce({ state: 'in_progress', can_cancel: false, currency_code: 'dzd', earnings: null, company: false, cash: null }).mockResolvedValue({
            state: 'delivered',
            can_cancel: false,
            currency_code: 'dzd',
            earnings: { price: 800, commission: 80, net: 720 },
            company: false,
            cash: { collected: 962, smayta: 242, prepaid: true },
        });
        const r = await render(<TripEnd route={route} />);
        expect(text(r.root)).toContain('Working out what you earned');
        await ReactTestRenderer.act(async () => jest.advanceTimersByTime(1500));
        expect(text(r.root)).toContain('720 DZD');
        expect(text(r.root)).toContain('-80 DZD');
        expect(text(r.root)).toContain('242 DZD of commission and tax was already taken');
        expect(mockApi.miViaje).toHaveBeenCalledTimes(2);
    });

    it('enseña recogida, destino, tarifa con impuestos y que no cobra al cliente', async () => {
        mockApi.miViaje.mockResolvedValue({
            state: 'delivered',
            can_cancel: false,
            currency_code: 'dzd',
            earnings: { price: 800, commission: 80, net: 720 },
            company: false,
            cash: null,
            fare: { total: 952, taxes: 152 },
            payment: 'online',
        });
        const r = await render(<TripEnd route={{ params: { orderId: 'order_1', pickup: 'Rue A, Oran', dropoff: 'Rue B, Oran' } }} />);
        for (const shown of ['Rue A, Oran', 'Rue B, Oran', '952 DZD', '-152 DZD', '800 DZD', '720 DZD', 'Paid through Smayta']) expect(text(r.root)).toContain(shown);
    });

    it('si Smayta aún no tiene el viaje, vuelve a preguntar y enseña la cuenta', async () => {
        mockApi.miViaje
            .mockResolvedValueOnce(null)
            .mockResolvedValue({ state: 'delivered', can_cancel: false, currency_code: 'dzd', earnings: { price: 800, commission: 80, net: 720 }, company: false, cash: null });
        const r = await render(<TripEnd route={route} />);
        await ReactTestRenderer.act(async () => jest.advanceTimersByTime(1500));
        expect(mockApi.miViaje).toHaveBeenCalledTimes(2);
        expect(text(r.root)).toContain('720 DZD');
    });

    it('con un servidor antiguo deja de preguntar tras unos intentos y lo dice', async () => {
        mockApi.miViaje.mockResolvedValue(null);
        const r = await render(<TripEnd route={route} />);
        for (let i = 0; i < 20; i++) await ReactTestRenderer.act(async () => jest.advanceTimersByTime(12000));
        expect(mockApi.miViaje).toHaveBeenCalledTimes(6);
        expect(text(r.root)).toContain('We do not have the figures for this trip yet');
    });

    it('sin cuenta de Smayta no insiste', async () => {
        mockSession.token = null;
        mockApi.miViaje.mockResolvedValue(null);
        await render(<TripEnd route={route} />);
        await ReactTestRenderer.act(async () => jest.advanceTimersByTime(60000));
        expect(mockApi.miViaje).toHaveBeenCalledTimes(1);
    });
});

describe('cancelar un viaje aceptado', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        forgetPositions();
        // Como LocationContext con el seguimiento activo: lee el GPS y lo apunta.
        mockTrack.mockImplementation(async () => {
            rememberPosition(mockFix());
            return mockFix();
        });
    });

    it('con el seguimiento apagado cancela igual, sin enviar la última posición guardada', async () => {
        mockTrack.mockResolvedValue(undefined);
        mockApi.cancelarViaje.mockResolvedValue({ id: 'tcan_1', answer_until: null });
        const r = await render(<TripCancel route={route} />);
        await press(r.root, 'cancel-reason-other');
        await press(r.root, 'Cancel the trip');
        expect(mockApi.cancelarViaje).toHaveBeenCalledWith('order_1', { reason: 'other', note: null, positions: [] });
    });

    it('envía el motivo y la posición, pregunta qué pasó y vuelve a la lista', async () => {
        const created = { id: 'tcan_1', cancelled_by: 'driver', answer_until: '2026-12-25T10:00:00.000Z', status: 'following' };
        mockApi.cancelarViaje.mockResolvedValue(created);
        mockApi.contestarCancelacion.mockResolvedValue({ ...created, answer_until: null });
        const r = await render(<TripCancel route={route} />);
        expect(r.root.findAll((n) => n.props.testID === 'Cancel the trip')[0].props.disabled).toBe(true);
        await press(r.root, 'cancel-reason-customer_asked');
        await press(r.root, 'Cancel the trip');
        expect(mockApi.cancelarViaje).toHaveBeenCalledWith('order_1', { reason: 'customer_asked', note: null, positions: [expect.objectContaining({ lat: 36.75, lng: 3.06, accuracy: 8 })] });

        expect(text(r.root)).toContain('The customer will not see your answers');
        await press(r.root, 'chip-yes', 0);
        await press(r.root, 'chip-customer');
        await press(r.root, 'chip-no', 1);
        // El primer «sí/no» es si estuvo con el cliente y el segundo, si hizo el viaje.
        await press(r.root, 'Send');
        expect(mockApi.contestarCancelacion).toHaveBeenCalledWith('tcan_1', { together: true, asked_by: 'customer', trip_made: false, note: null });
        expect(mockPopToTop).toHaveBeenCalled();
    });

    it('si el servidor no deja, se queda en la pantalla y dice por qué', async () => {
        mockApi.cancelarViaje.mockRejectedValue(new Error('no'));
        const r = await render(<TripCancel route={route} />);
        await press(r.root, 'cancel-reason-other');
        await press(r.root, 'Cancel the trip');
        expect(mockToast.error).toHaveBeenCalledWith('error');
        expect(mockPopToTop).not.toHaveBeenCalled();
    });
});
