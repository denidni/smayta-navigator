import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text as NativeText } from 'react-native';
import SmaytaNoTripsNotice from '../src/components/SmaytaNoTripsNotice';
import { smayta } from '../src/utils/smayta-api';

let mockToken = 'token';
const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    useFocusEffect: (effect) => require('react').useEffect(effect, [effect]),
}));
jest.mock('../src/utils/localize', () => ({
    translate: (key, vars = {}) => {
        const text = key.split('.').reduce((value, part) => value?.[part], require('../translations/es.json'));
        return Object.entries(vars).reduce((out, [name, value]) => out.replace(`{{${name}}}`, value), text ?? `[missing ${key}]`);
    },
}));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: (amount, currency) => `${amount} ${currency}` }));
jest.mock('../src/utils/smayta-api', () => ({ getSmaytaToken: () => mockToken, smayta: { efectivo: jest.fn() } }));
jest.mock('tamagui', () => {
    const { Text, View } = require('react-native');
    return { Text, YStack: View };
});

let tree;
async function render(cash) {
    smayta.efectivo.mockResolvedValue(cash);
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(<SmaytaNoTripsNotice />);
    });
    return tree.root.findAllByType(NativeText).map((node) => [node.props.children].flat().join('')).join('\n');
}
const cash = (prepaid, deposits = [], blocked = false) => ({ blocked, deposits, accounts: {}, prepaid });
const dzd = (balance) => ({ currency_code: 'dzd', balance, min_balance: 100, blocked: balance < 100 });

describe('aviso de que no llegan viajes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockToken = 'token';
    });
    afterEach(() => ReactTestRenderer.act(() => tree.unmount()));

    it('con poco saldo dice cuánto falta y abre «Mi saldo»', async () => {
        expect(await render(cash(dzd(58)))).toContain('Recarga al menos 42 DZD');
        tree.root.findAllByProps({ accessibilityRole: 'button' })[0].props.onPress();
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaWallet');
    });
    it('con comisión pendiente la suma', async () => {
        const deposit = { status: 'pending', currency_code: 'dzd', settle: { commission: 232 } };
        expect(await render(cash(dzd(18), [deposit]))).toContain('Debes 232 DZD de comisión. Recarga al menos 314 DZD');
    });
    it('con efectivo por ingresar también avisa', async () => {
        expect(await render(cash(null, [{ status: 'review' }], true))).toContain('No recibes viajes nuevos hasta que ingreses');
    });
    it.each([
        ['con saldo suficiente', cash(dzd(250))],
        ['con un viaje en efectivo en marcha', cash(dzd(250), [], true)],
    ])('%s no sale nada', async (_, value) => {
        expect(await render(value)).toBe('');
    });
    it('sin la cuenta de Smayta abierta pide abrirla y no pregunta el saldo', async () => {
        mockToken = null;
        expect(await render(cash(dzd(0)))).toContain('Abre tu cuenta de Smayta');
        expect(smayta.efectivo).not.toHaveBeenCalled();
        tree.root.findAllByProps({ accessibilityRole: 'button' })[0].props.onPress();
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaAccount');
    });
});
