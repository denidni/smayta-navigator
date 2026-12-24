/** «Mis facturas» del conductor con el sello «Profesional verificado» (Argelia). */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import SmaytaAccountScreen from '../src/screens/SmaytaAccountScreen';
import SmaytaInvoicesScreen from '../src/screens/SmaytaInvoicesScreen';
import { smayta } from '../src/utils/smayta-api';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => {
    const navigation = { navigate: (...args) => mockNavigate(...args), setParams: jest.fn() };
    return {
        useFocusEffect: (fn) => require('react').useEffect(fn, [fn]),
        useNavigation: () => navigation,
        useRoute: () => ({ params: {} }),
    };
});
jest.mock('react-native-fs', () => ({ CachesDirectoryPath: '/cache', writeFile: jest.fn(async () => undefined), unlink: jest.fn(async () => undefined) }));
jest.mock('react-native-share', () => ({ __esModule: true, default: { open: jest.fn(async () => undefined) } }));
jest.mock('../src/components/SmaytaSocialLogin', () => () => null);
jest.mock('../src/utils/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: (amount, currency) => `${amount} ${currency}` }));
jest.mock('../src/utils', () => ({ config: (_key, value) => value }));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => 'es',
    translate: (key, vars = {}) =>
        Object.entries(vars).reduce(
            (text, [k, v]) => text.replace(`{{${k}}}`, v),
            key.split('.').reduce((value, part) => value?.[part], require('../translations/es.json')) ?? `[missing ${key}]`
        ),
}));
jest.mock('../src/utils/smayta-api', () => ({
    getSmaytaToken: () => 'token',
    clearSmaytaToken: jest.fn(),
    smaytaWebUrl: () => 'https://smayta.test',
    smaytaWebCountry: () => 'dz',
    smayta: { facturas: jest.fn(), facturaPdf: jest.fn(), me: jest.fn(), privacyStatus: jest.fn(async () => null), transportista: jest.fn(), cartera: jest.fn() },
}));
jest.mock('../src/components/SmaytaUi', () => {
    const React = require('react');
    const { Pressable, Text, View } = require('react-native');
    return {
        Card: ({ children }) => <View>{children}</View>,
        BigButton: ({ title, onPress }) => (
            <Pressable accessibilityLabel={title} onPress={onPress}>
                <Text>{title}</Text>
            </Pressable>
        ),
        Field: () => null,
        smaytaErrorMessage: String,
    };
});
jest.mock('tamagui', () => {
    const { Pressable, Text, View } = require('react-native');
    return { Button: Object.assign(Pressable, { Text }), Checkbox: Object.assign(() => null, { Indicator: View }), Separator: View, Spinner: View, Text, XStack: View, YStack: View };
});

const invoice = (n) => ({ id: `trfa_${n}`, number: `SG-2026-000${n}`, date: '2026-12-24', route: 'Alger → Blida', customer: 'Ana Gil', total: 800, currency_code: 'dzd' });

async function render(Screen) {
    let tree;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(<Screen />);
    });
    const buttons = (label) => tree.root.findAll((n) => typeof n.type !== 'string' && n.props.accessibilityLabel === label && n.props.onPress && !n.parent?.props.accessibilityLabel);
    return { text: () => tree.root.findAll((n) => n.type === 'Text').map((n) => [n.props.children].flat().join('')).join('\n'), buttons, press: (label, i = 0) => ReactTestRenderer.act(async () => buttons(label)[i].props.onPress()) };
}

describe('Mis facturas', () => {
    beforeEach(() => jest.clearAllMocks());

    it('las enseña, sigue desde la última y comparte el PDF sin dejarlo en el móvil', async () => {
        smayta.facturas.mockImplementation(async (after) => (after ? { facturas: [invoice(1)], more: false } : { facturas: [invoice(3), invoice(2)], more: true }));
        smayta.facturaPdf.mockResolvedValue({ filename: 'facture-SG-2026-0003.pdf', data: 'JVBERi0=' });
        const s = await render(SmaytaInvoicesScreen);
        expect(s.text()).toContain('SG-2026-0003');
        expect(s.text()).toContain('24/12/2026');
        await s.press('Ver más');
        expect(smayta.facturas).toHaveBeenLastCalledWith('trfa_2');
        expect(s.text()).toContain('SG-2026-0001');
        expect(s.buttons('Ver más')).toHaveLength(0);

        await s.press('Abrir o enviar el PDF');
        const path = '/cache/facture-SG-2026-0003.pdf';
        expect(RNFS.writeFile).toHaveBeenCalledWith(path, 'JVBERi0=', 'base64');
        expect(Share.open).toHaveBeenCalledWith(expect.objectContaining({ url: `file://${path}`, type: 'application/pdf' }));
        expect(RNFS.unlink).toHaveBeenCalledWith(path);
    });

    it('en «Mi cuenta» solo sale con el sello', async () => {
        smayta.me.mockResolvedValue({ first_name: 'Karim', email: 'k@prueba.test' });
        smayta.cartera.mockResolvedValue({ wallet: null, driver: null });
        const driver = { id: 't1', status: 'active', driver_app: true, missing_documents: [] };
        for (const [professional, shown] of [[undefined, 0], [null, 0], [{ verified: false }, 0], [{ verified: true }, 1]]) {
            smayta.transportista.mockResolvedValue({ ...driver, professional });
            const s = await render(SmaytaAccountScreen);
            expect(s.buttons('Ver mis facturas')).toHaveLength(shown);
            if (shown) await s.press('Ver mis facturas');
        }
        expect(mockNavigate).toHaveBeenCalledWith('SmaytaInvoices');
    });
});
