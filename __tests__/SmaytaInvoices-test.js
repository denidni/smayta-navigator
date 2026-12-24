/** «Mis facturas» del conductor con el sello «Profesional verificado» (Argelia). */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import SmaytaAccountScreen from '../src/screens/SmaytaAccountScreen';
import DriverAccountScreen from '../src/screens/DriverAccountScreen';
import SmaytaInvoicesScreen from '../src/screens/SmaytaInvoicesScreen';
import { smayta } from '../src/utils/smayta-api';

const mockNavigate = jest.fn();
let mockFocus;
let mockToken = 'token';
jest.mock('@react-navigation/native', () => {
    const navigation = { navigate: (...args) => mockNavigate(...args), setParams: jest.fn() };
    return {
        useFocusEffect: (fn) =>
            require('react').useEffect(() => {
                mockFocus = fn;
                return fn();
            }, [fn]),
        useNavigation: () => navigation,
        useRoute: () => ({ params: {} }),
    };
});
jest.mock('react-native-fs', () => ({ CachesDirectoryPath: '/cache', writeFile: jest.fn(async () => undefined), mkdir: jest.fn(async () => undefined), exists: jest.fn(async () => true), readDir: jest.fn(async () => []), unlink: jest.fn(async () => undefined) }));
jest.mock('react-native-share', () => ({ __esModule: true, default: { open: jest.fn(async () => undefined) } }));
jest.mock('../src/components/SmaytaSocialLogin', () => () => null);
jest.mock('../src/utils/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: (amount, currency) => `${amount} ${currency}` }));
jest.mock('../src/utils', () => ({ config: (_key, value) => value, abbreviateName: String, showActionSheet: jest.fn() }));
jest.mock('react-native-image-picker', () => ({}));
jest.mock('@backpackapp-io/react-native-toast', () => ({ toast: {}, ToastPosition: {} }));
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: () => null }));
jest.mock('react-native-device-info', () => ({ __esModule: true, default: { getVersion: () => '1', getBuildNumber: () => '1' } }));
jest.mock('../src/utils/storage', () => ({ __esModule: true, default: {} }));
jest.mock('../src/hooks/use-app-theme', () => () => ({ schemes: [], userColorScheme: 'light' }));
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ driver: { getAttribute: () => 'Karim' } }) }));
jest.mock('../src/contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (key) => require('../src/utils/localize').translate(key), language: { native: 'Español' }, languages: [] }) }));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => 'es',
    translate: (key, vars = {}) =>
        Object.entries(vars).reduce(
            (text, [k, v]) => text.replace(`{{${k}}}`, v),
            key.split('.').reduce((value, part) => value?.[part], require('../translations/es.json')) ?? `[missing ${key}]`
        ),
}));
jest.mock('../src/utils/smayta-api', () => ({
    getSmaytaToken: () => mockToken,
    clearSmaytaToken: jest.fn(),
    smaytaWebUrl: () => 'https://smayta.test',
    smaytaWebCountry: () => 'dz',
    smayta: { facturas: jest.fn(), facturaPdf: jest.fn(), me: jest.fn(), privacyStatus: jest.fn(async () => null), transportista: jest.fn(), smaytaChatsUnread: jest.fn(async () => 0), cartera: jest.fn() },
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
    const theme = new Proxy({}, { get: () => ({ val: '#000' }) });
    return { useTheme: () => theme, Avatar: Object.assign(View, { Image: () => null, Fallback: () => null }), Button: Object.assign(Pressable, { Text, Icon: View }), Checkbox: Object.assign(() => null, { Indicator: View }), Separator: View, Spinner: View, Text, XStack: View, YStack: View };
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

    it('las enseña, sigue desde la última y comparte el PDF sin borrarlo antes de que la otra app lo lea', async () => {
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
        const path = '/cache/smayta-facturas/facture-SG-2026-0003.pdf';
        expect(RNFS.writeFile).toHaveBeenCalledWith(path, 'JVBERi0=', 'base64');
        expect(Share.open).toHaveBeenCalledWith(expect.objectContaining({ url: `file://${path}`, type: 'application/pdf' }));
        expect(RNFS.unlink).not.toHaveBeenCalled();
    });

    it('al abrir la pantalla borra solo los PDF de hace más de una hora', async () => {
        smayta.facturas.mockResolvedValue({ facturas: [], more: false });
        const file = (name, minutes) => ({ path: `/cache/smayta-facturas/${name}`, mtime: new Date(Date.now() - minutes * 60000) });
        RNFS.readDir.mockResolvedValueOnce([file('vieja.pdf', 61), file('nueva.pdf', 5)]);
        await render(SmaytaInvoicesScreen);
        expect(RNFS.unlink.mock.calls).toEqual([['/cache/smayta-facturas/vieja.pdf']]);
    });

    it('en el menú del conductor aparece al volver con el sello y se quita al salir de la cuenta', async () => {
        const focus = () => ReactTestRenderer.act(async () => void mockFocus());
        smayta.transportista.mockResolvedValue({ professional: { verified: true } });
        mockToken = null;
        const s = await render(DriverAccountScreen);
        expect(s.text()).not.toContain('Mis facturas');
        mockToken = 'token';
        await focus();
        expect(s.text()).toContain('Mis facturas');
        mockToken = null;
        await focus();
        expect(s.text()).not.toContain('Mis facturas');
        mockToken = 'token';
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
