import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Linking, Text as NativeText } from 'react-native';
import SmaytaWalletScreen from '../src/screens/SmaytaWalletScreen';
import { smayta } from '../src/utils/smayta-api';

const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    useFocusEffect: (effect) => require('react').useEffect(effect, [effect]),
}));
jest.mock('../src/utils/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => 'es',
    translate: (key, vars = {}) => {
        const text = key.split('.').reduce((value, part) => value?.[part], require('../translations/es.json'));
        return Object.entries(vars).reduce((out, [name, value]) => out.replace(`{{${name}}}`, value), text ?? `[missing ${key}]`);
    },
}));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: (amount, currency) => `${amount} ${currency}` }));
jest.mock('../src/utils/smayta-api', () => ({
    getSmaytaToken: () => 'token',
    smaytaWebPageUrl: (path) => `https://smayta.test/dz${path}`,
    // Como la de verdad con el pase: va al destino firmado, no al camino pedido.
    smaytaWebSignedInUrl: jest.fn(async (goal) => `https://smayta.test/dz/app/entrar?t=pase&a=${goal}`),
    smayta: { cartera: jest.fn(), efectivo: jest.fn() },
}));
jest.mock('../src/components/SmaytaUi', () => {
    const React = require('react');
    const { Pressable, Text, View } = require('react-native');
    return {
        Card: ({ children }) => <View>{children}</View>,
        BigButton: ({ title, onPress }) => (
            <Pressable onPress={onPress} accessibilityLabel={title}>
                <Text>{title}</Text>
            </Pressable>
        ),
        Field: () => null,
        pickPhoto: jest.fn(),
        smaytaErrorMessage: String,
    };
});
jest.mock('tamagui', () => {
    const { Text, View } = require('react-native');
    return { Separator: View, Spinner: View, Text, XStack: View, YStack: View };
});

const wallet = (movements = []) => ({ wallet: { enabled: true, balance: 0, currency_code: 'dzd', movements }, driver: null });
const cash = (prepaid, deposits = [], blocked = false) => ({ blocked, blocked_at: null, deposits, accounts: {}, ...(prepaid === undefined ? {} : { prepaid }) });
const deposit = { id: 'd1', reference: 'SMT-1', status: 'pending', currency_code: 'dzd', amount: 962, trips: 1, created_at: '2026-12-23T10:00:00Z', note: null, settle: { commission: 232 } };

async function render(cartera, efectivo) {
    smayta.cartera.mockResolvedValue(cartera);
    smayta.efectivo.mockResolvedValue(efectivo);
    let tree;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(<SmaytaWalletScreen />);
    });
    const text = tree.root
        .findAllByType(NativeText)
        .map((node) => [node.props.children].flat().join(''))
        .join('\n');
    return { tree, text };
}

describe('saldo para la comisión por adelantado', () => {
    beforeEach(() => jest.clearAllMocks());

    it('con saldo dice que puede recibir viajes', async () => {
        const { text } = await render(wallet(), cash({ currency_code: 'dzd', balance: 250, min_balance: 100, blocked: false }));
        expect(text).toContain('250 DZD');
        expect(text).toContain('Puedes recibir viajes. El saldo mínimo es 100 DZD.');
        expect(text).not.toContain('missing');
    });

    it('sin saldo dice cuánto recargar y abre la recarga en la web', async () => {
        const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
        const { tree, text } = await render(wallet(), cash({ currency_code: 'dzd', balance: 18, min_balance: 100, blocked: true }));
        expect(text).toContain('Recarga al menos 82 DZD');
        await ReactTestRenderer.act(async () => tree.root.findByProps({ accessibilityLabel: 'Recargar mi saldo' }).props.onPress());
        expect(open).toHaveBeenLastCalledWith('https://smayta.test/dz/app/entrar?t=pase&a=cartera');
        await ReactTestRenderer.act(async () => tree.root.findAllByType(NativeText).find((node) => node.props.children === 'Dónde recargar en efectivo').props.onPress());
        expect(open).toHaveBeenLastCalledWith('https://smayta.test/dz/puntos-recarga');
        expect(tree.root.findAllByType(NativeText).filter((node) => /^Recargar/.test(node.props.children))).toHaveLength(1);
    });

    it('si debe la comisión de un viaje, la suma y no enseña dos avisos', async () => {
        const { text } = await render(wallet(), cash({ currency_code: 'dzd', balance: 18, min_balance: 100, blocked: true }, [deposit], true));
        expect(text).toContain('Debes 232 DZD de comisión. Recarga al menos 314 DZD');
        // El mismo efectivo no aparece como otra deuda, sino como la otra opción.
        expect(text).toContain('Otra opción: ingresar todo el efectivo');
        expect(text).toContain('Solo tienes que hacer una de las dos cosas');
        expect(text).not.toContain('Efectivo por ingresar a Smayta');
        expect(text).not.toContain('No recibes viajes nuevos hasta que ingreses');
    });

    it('con saldo pero con un viaje en efectivo en marcha o un justificante por revisar, no dice que puede recibir viajes', async () => {
        for (const deposits of [[], [{ ...deposit, status: 'review', settle: null }]]) {
            const { text } = await render(wallet(), cash({ currency_code: 'dzd', balance: 250, min_balance: 100, blocked: false }, deposits, true));
            expect(text).toContain('Tu saldo es suficiente. El mínimo es 100 DZD.');
            expect(text).not.toContain('Puedes recibir viajes');
            expect(text).toContain('No recibes viajes nuevos hasta que ingreses');
        }
    });

    it('con otro ingreso que recargar no resuelve, lo dice y solo ofrece elegir en el que se puede', async () => {
        for (const other of [
            { ...deposit, id: 'd2', amount: 500, settle: null },
            { ...deposit, id: 'd2', amount: 500, status: 'review' },
        ]) {
            const { text } = await render(wallet(), cash({ currency_code: 'dzd', balance: 18, min_balance: 100, blocked: true }, [deposit, other], true));
            expect(text).toContain('Debes 232 DZD de comisión');
            expect(text).toContain('Además tienes otro efectivo por ingresar o por comprobar');
            expect(text).toContain('Efectivo por ingresar a Smayta');
            expect(text.split('Solo tienes que hacer una de las dos cosas')).toHaveLength(2);
            expect(text.indexOf('una de las dos')).toBeLessThan(text.indexOf('962 DZD'));
            expect(text.indexOf('962 DZD')).toBeLessThan(text.indexOf('500 DZD'));
        }
    });

    it('con un servidor que aún no lo tiene, todo sigue como antes', async () => {
        const { text } = await render(wallet(), cash(undefined, [deposit], true));
        expect(text).toContain('No recibes viajes nuevos hasta que ingreses');
        expect(text).not.toContain('Saldo para recibir viajes');
        expect(text).toContain('Efectivo por ingresar a Smayta');
        expect(text).not.toContain('una de las dos');
    });

    it('nombra la comisión y el regalo en los movimientos', async () => {
        const movement = (id, amount, detail, source) => ({ id, type: 'adjust', amount, created_at: '2026-12-23T10:00:00Z', source, detail });
        const { text } = await render(wallet([movement('1', -232, 'driver_commission', 'transport'), movement('2', 250, 'driver_gift', 'transport')]), cash(null));
        expect(text).toContain('Comisión de SmaytaGo');
        expect(text).toContain('Regalo de bienvenida');
    });
});

describe('aviso de la declaración a la DGI', () => {
    const earnings = { balances: [], payouts: [], wallet_enabled: false, wallet_currency: 'dzd', empresa: null };
    const of = (currency_code, driver) => ({ wallet: { ...wallet().wallet, currency_code }, driver });

    it('lo ve el conductor de Argelia, con lo que se comunica', async () => {
        const { text } = await render(of('dzd', earnings), cash());
        expect(text).toContain('Impuestos y datos de tus viajes');
        expect(text).toContain('tu nombre, NIF y NIN');
    });

    it('no sale en España ni a quien no es conductor', async () => {
        expect((await render(of('eur', earnings), cash())).text).not.toContain('NIN');
        expect((await render(of('dzd', null), cash())).text).not.toContain('NIN');
    });
});
