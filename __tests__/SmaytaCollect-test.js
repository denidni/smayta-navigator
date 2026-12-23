import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { NativeModules, Text as NativeText } from 'react-native';
import SmaytaCollectScreen from '../src/screens/SmaytaCollectScreen';
import { cashToCollect, smaytaTripId } from '../src/utils/smayta-order';
import { smayta, SmaytaApiError, getSmaytaToken } from '../src/utils/smayta-api';

const mockNavigation = { navigate: jest.fn(), goBack: jest.fn() };
const mockStored = {};
const mockFocus = { value: true, set: null };
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    // Como el de verdad: al tapar la pantalla se limpia sin desmontarla.
    useFocusEffect: (effect) => {
        const { useEffect, useState } = require('react');
        const [focused, setFocused] = useState(mockFocus.value);
        mockFocus.set = setFocused;
        useEffect(() => (focused ? effect() : undefined), [effect, focused]);
    },
}));
jest.mock('react-native-svg', () => {
    const { View } = require('react-native');
    return { SvgXml: ({ xml }) => <View testID='qr' accessibilityHint={xml} /> };
});
jest.mock('react-native-launch-navigator', () => ({}));
jest.mock('../src/utils/location', () => ({ getCoordinates: jest.fn() }));
jest.mock('../src/utils/storage', () => ({
    get: (key) => mockStored[key],
    set: (key, value) => {
        mockStored[key] = value;
    },
    getString: jest.fn(),
    setString: jest.fn(),
}));
jest.mock('../src/utils/index', () => ({ config: jest.fn(), showActionSheet: jest.fn(), resizePhoto: jest.fn() }));
jest.mock('react-native-image-picker', () => ({}));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => 'es',
    translate: (key, vars = {}) => {
        const text = key.split('.').reduce((value, part) => value?.[part], require('../translations/es.json'));
        return Object.entries(vars).reduce((out, [name, value]) => out.replace(`{{${name}}}`, value), text ?? `[missing ${key}]`);
    },
}));
jest.mock('../src/utils/smayta-api', () => {
    class SmaytaApiError extends Error {
        constructor(status, message, code) {
            super(message);
            this.status = status;
            this.code = code;
        }
    }
    return { SmaytaApiError, getSmaytaToken: jest.fn(() => 'token'), smayta: { openCollect: jest.fn(), collectStatus: jest.fn() } };
});
jest.mock('tamagui', () => {
    const { Pressable, Text, View } = require('react-native');
    const Button = ({ children, onPress }) => <Pressable onPress={onPress}>{children}</Pressable>;
    Button.Icon = View;
    Button.Text = Text;
    return { Button, Input: View, Spinner: View, Text, XStack: View, YStack: View, useTheme: () => ({}) };
});

const URL = 'https://smayta.dz/pagar/vAbCdEfGhIjKlMnOpQrStUv';
const pending = () => ({ status: 'pending', amount: 1200, currency_code: 'dzd', url: URL, qr_svg: '<svg/>', expires_at: new Date(Date.now() + 300_000).toISOString() });
const status = (value) => ({ status: value, amount: 1200, currency_code: 'dzd', url: null, qr_svg: null, expires_at: null });
const order = (meta) => ({ getAttribute: (key) => (key === 'meta' ? meta : undefined) });
const cashTrip = { smayta_payment: 'cash', smayta_cash_amount: 1212, smayta_cash_currency: 'DZD', smayta_viaje_id: 'viaje_1' };

let tree;
async function render() {
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(<SmaytaCollectScreen route={{ params: { tripId: 'viaje_1' } }} />);
    });
}
const text = () =>
    tree.root
        .findAllByType(NativeText)
        .map((node) => [node.props.children].flat().join(''))
        .join('\n');
const press = async (title) => {
    const label = tree.root.findAllByType(NativeText).find((node) => node.props.children === title);
    let node = label;
    while (!node.props.onPress) node = node.parent;
    // Sin esperar a que termine: la respuesta puede tardar.
    await ReactTestRenderer.act(async () => void node.props.onPress());
};
const focus = (value) => ReactTestRenderer.act(async () => mockFocus.set(value));
const pass = (ms) => ReactTestRenderer.act(async () => jest.advanceTimersByTimeAsync(ms));

describe('cobrar un viaje con SmaytaPay', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        getSmaytaToken.mockReturnValue('token');
        for (const key of Object.keys(mockStored)) delete mockStored[key];
        NativeModules.SmaytaCollect = {
            getState: jest.fn(async () => ({ supported: true, enabled: true })),
            start: jest.fn(async () => true),
            stop: jest.fn(async () => null),
            openSettings: jest.fn(async () => true),
        };
        smayta.openCollect.mockImplementation(async () => pending());
        smayta.collectStatus.mockResolvedValue({ ...pending(), url: null, qr_svg: null });
    });
    afterEach(async () => {
        await ReactTestRenderer.act(async () => tree.unmount());
        delete NativeModules.SmaytaCollect;
        jest.useRealTimers();
    });

    it('enseña el enlace por NFC y con el QR, y al pagar el cliente deja de pedir el efectivo', async () => {
        expect(cashToCollect(order(cashTrip))).toEqual({ amount: 1212, currency: 'DZD' });
        await render();
        expect(smayta.openCollect).toHaveBeenCalledWith('viaje_1');
        expect(text()).toContain('acerque su móvil');
        expect(tree.root.findByProps({ testID: 'qr' }).props.accessibilityHint).toBe('<svg/>');
        expect(NativeModules.SmaytaCollect.start).toHaveBeenLastCalledWith(URL, expect.any(Number));

        // Sigue pendiente: no se pierde el QR.
        await pass(3000);
        expect(tree.root.findAllByProps({ testID: 'qr' }).length).toBeGreaterThan(0);

        smayta.collectStatus.mockResolvedValue(status('paid'));
        await pass(3000);
        expect(text()).toContain('Pagado');
        expect(text()).toContain('No le cobres nada en efectivo');
        expect(NativeModules.SmaytaCollect.stop).toHaveBeenCalled();
        expect(cashToCollect(order(cashTrip))).toBeNull();
        expect(cashToCollect(order({ ...cashTrip, smayta_viaje_id: 'viaje_2' }))).not.toBeNull();
        expect(text()).not.toContain('missing');
        await press('Volver al viaje');
        expect(mockNavigation.goBack).toHaveBeenCalled();
    });

    it('con otra pantalla delante no se enseña por NFC, ni si el móvil contesta tarde, y al volver sí', async () => {
        const native = NativeModules.SmaytaCollect;
        const shown = pending();
        smayta.openCollect.mockResolvedValue(shown);
        let answer;
        native.getState.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        await render();
        expect(native.start).toHaveBeenCalledTimes(1);

        native.stop.mockClear();
        await focus(false);
        expect(native.stop).toHaveBeenCalled();
        await ReactTestRenderer.act(async () => answer({ supported: true, enabled: true }));
        expect(native.start).toHaveBeenCalledTimes(1);

        // El mismo enlace sigue valiendo: se vuelve a enseñar.
        await focus(true);
        expect(native.start.mock.calls.length).toBeGreaterThan(1);
        expect(native.start).toHaveBeenLastCalledWith(URL, new Date(shown.expires_at).getTime());
        expect(native.stop.mock.invocationCallOrder.at(-1)).toBeLessThan(native.start.mock.invocationCallOrder.at(-1));
    });

    it('al volver a la pantalla sigue preguntando si han pagado', async () => {
        const shown = pending();
        smayta.openCollect.mockResolvedValue(shown);
        let answer;
        smayta.collectStatus.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        await render();
        await pass(3000);
        await focus(false);
        // La respuesta llega con otra pantalla delante; mientras tanto no se pregunta.
        await ReactTestRenderer.act(async () => answer({ ...shown, url: null, qr_svg: null }));
        await pass(9000);
        expect(smayta.collectStatus).toHaveBeenCalledTimes(1);

        smayta.collectStatus.mockResolvedValue(status('paid'));
        await focus(true);
        await pass(3000);
        expect(text()).toContain('Pagado');
    });

    it('si la sesión caduca mientras espera, pide entrar y al volver ve el pago', async () => {
        await render();
        smayta.collectStatus.mockRejectedValue(new SmaytaApiError(401, 'x'));
        NativeModules.SmaytaCollect.stop.mockClear();
        await pass(3000);
        expect(text()).toContain('Entrar en mi cuenta');
        expect(NativeModules.SmaytaCollect.stop).toHaveBeenCalled();
        await pass(9000);
        expect(smayta.collectStatus).toHaveBeenCalledTimes(1);

        smayta.collectStatus.mockResolvedValue(status('paid'));
        await focus(false);
        await focus(true);
        await pass(3000);
        expect(text()).toContain('Pagado');
    });

    it('si al volver sale un error, deja de enseñarse por NFC', async () => {
        await render();
        await focus(false);
        smayta.openCollect.mockRejectedValueOnce(new SmaytaApiError(400, 'x', 'collect_off'));
        await focus(true);
        const { start, stop } = NativeModules.SmaytaCollect;
        expect(text()).toContain('Cobra en efectivo');
        expect(stop.mock.invocationCallOrder.at(-1)).toBeGreaterThan(start.mock.invocationCallOrder.at(-1));

        // Al reintentar se vuelve a enseñar.
        await press('Volver a intentarlo');
        expect(start.mock.invocationCallOrder.at(-1)).toBeGreaterThan(stop.mock.invocationCallOrder.at(-1));
    });

    it('una respuesta del enlace anterior no caduca el nuevo', async () => {
        const old = pending();
        smayta.openCollect.mockResolvedValue(old);
        await render();
        let answer;
        smayta.collectStatus.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        await pass(3000);
        await pass(300_000);
        smayta.openCollect.mockImplementation(async () => pending());
        await press('Enseñarlo otra vez');
        await ReactTestRenderer.act(async () => answer({ ...old, url: null, qr_svg: null }));
        await pass(1000);
        expect(text()).toContain('Esperando el pago');
        expect(tree.root.findAllByProps({ testID: 'qr' }).length).toBeGreaterThan(0);
    });

    it('pagado no vuelve a pendiente por una respuesta atrasada', async () => {
        await render();
        let answer;
        smayta.collectStatus.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        await pass(3000);
        await pass(300_000);
        let reopened;
        smayta.openCollect.mockImplementationOnce(() => new Promise((resolve) => (reopened = resolve)));
        await press('Enseñarlo otra vez');
        await ReactTestRenderer.act(async () => answer(status('paid')));
        expect(text()).toContain('Pagado');
        await ReactTestRenderer.act(async () => reopened(pending()));
        expect(text()).toContain('Pagado');
        expect(tree.root.findAllByProps({ testID: 'qr' })).toHaveLength(0);
    });

    it('si el enlace llega con la pantalla ya cerrada, no se enseña', async () => {
        let answer;
        smayta.openCollect.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        await render();
        await focus(false);
        await ReactTestRenderer.act(async () => answer(pending()));
        expect(NativeModules.SmaytaCollect.start).not.toHaveBeenCalled();
    });

    it('en iPhone (sin el módulo de NFC) queda el QR', async () => {
        delete NativeModules.SmaytaCollect;
        await render();
        expect(text()).toContain('escanee este código');
        expect(text()).not.toContain('Encender el NFC');
        expect(tree.root.findAllByProps({ testID: 'qr' }).length).toBeGreaterThan(0);
    });

    it('con el NFC apagado ofrece encenderlo', async () => {
        NativeModules.SmaytaCollect.getState.mockResolvedValue({ supported: true, enabled: false });
        await render();
        await press('Encender el NFC');
        expect(NativeModules.SmaytaCollect.openSettings).toHaveBeenCalled();
    });

    it('caducado deja de enseñarse y se puede volver a pedir', async () => {
        smayta.collectStatus.mockResolvedValue(status('available'));
        await render();
        await pass(301_000);
        expect(text()).toContain('El código ha caducado');
        expect(tree.root.findAllByProps({ testID: 'qr' })).toHaveLength(0);
        await press('Enseñarlo otra vez');
        expect(smayta.openCollect).toHaveBeenCalledTimes(2);
        expect(text()).toContain('Esperando el pago');
    });

    it('apagado, sin entrar o con otro error dice qué hacer', async () => {
        smayta.openCollect.mockRejectedValue(new SmaytaApiError(400, 'x', 'collect_off'));
        await render();
        expect(text()).toContain('no está disponible ahora. Cobra en efectivo');
        await ReactTestRenderer.act(async () => tree.unmount());

        smayta.openCollect.mockResolvedValue(status('off'));
        await render();
        expect(text()).toContain('Este viaje se cobra en efectivo.');
        await ReactTestRenderer.act(async () => tree.unmount());

        getSmaytaToken.mockReturnValue(null);
        await render();
        await press('Entrar en mi cuenta');
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaAccount', { goal: 'collect' });
    });

    it('solo los pedidos de Smayta llevan viaje, y los textos están en los cuatro idiomas', () => {
        expect(smaytaTripId(order(cashTrip))).toBe('viaje_1');
        expect(smaytaTripId(order({}))).toBeNull();
        const keys = Object.keys(require('../translations/es.json').Smayta.collect).sort();
        for (const lang of ['en', 'fr', 'ar']) expect(Object.keys(require(`../translations/${lang}.json`).Smayta.collect).sort()).toEqual(keys);
    });
});
