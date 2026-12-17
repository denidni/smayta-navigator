import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Image } from 'react-native';
import SmaytaCargoPhoto from '../src/components/SmaytaCargoPhoto';
import { clearSmaytaToken, setSmaytaToken } from '../src/utils/smayta-api';

let mockBlur;
jest.mock('@react-navigation/native', () => ({
    useFocusEffect: effect => require('react').useEffect(() => {
        mockBlur = effect();
        return mockBlur;
    }, [effect]),
}));
jest.mock('tamagui', () => ({ Button: 'CargoButton', Text: 'CargoText', YStack: 'CargoStack' }));
jest.mock('../src/contexts/LanguageContext', () => ({ useLanguage: () => ({ t: key => key }) }));
jest.mock('../src/utils/index', () => {
    const values = require('../scripts/configurar-pruebas.cjs').configuration('es');
    return { config: (key, fallback) => values[key] ?? fallback };
});
jest.mock('../src/utils/localize', () => ({ getLocale: () => 'es' }));
jest.mock('../src/utils/smayta-country', () => ({
    ...jest.requireActual('../src/utils/smayta-country'),
    verifyApiCountry: async () => ({ country: 'es', currency_code: 'eur' }),
}));
jest.mock('../src/utils/session-revocation-lifecycle', () => ({ signalNationalOnline: () => {} }));
jest.mock('../src/utils/smayta-secure-session', () => ({
    createSecureGoSession: () => {
        let token = null;
        let revision = 0;
        return {
            peek: () => token,
            revision: () => revision,
            access: async () => token,
            primary: async value => { revision++; token = value.token; },
            logout: async () => { revision++; token = null; },
        };
    },
}));
jest.mock('../src/utils/storage', () => {
    const values = new Map();
    return { getString: key => values.get(key), setString: (key, value) => values.set(key, value), remove: key => values.delete(key) };
});

const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';
const response = (status, json) => ({ status, ok: status === 200, text: async () => JSON.stringify(json) });
const tripId = 'viaje_carga_sintetica';
const previousFetch = global.fetch;
let renderer;
async function open() {
    await ReactTestRenderer.act(async () => { renderer = ReactTestRenderer.create(<SmaytaCargoPhoto tripId={tripId} />); });
}
const view = () => renderer.root.findByType('CargoButton').props.onPress();
const images = () => renderer.root.findAllByType(Image);

beforeEach(async () => {
    await setSmaytaToken('conductor-ficticio');
    global.fetch = jest.fn();
});
afterEach(async () => {
    if (renderer) await ReactTestRenderer.act(async () => renderer.unmount());
    renderer = undefined;
    global.fetch = previousFetch;
});

test('muestra la foto que responde al conductor asignado y la retira al salir', async () => {
    global.fetch.mockResolvedValue(response(200, { jpeg }));
    await open();
    expect(images()).toHaveLength(0);
    await ReactTestRenderer.act(async () => view());
    expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp('/store/transporte/viajes/' + tripId + '/foto-carga$')),
        expect.objectContaining({ method: 'GET', redirect: 'error', headers: expect.objectContaining({ authorization: 'Bearer conductor-ficticio' }) })
    );
    expect(images()[0].props.source).toEqual({ uri: 'data:image/jpeg;base64,' + jpeg });
    await ReactTestRenderer.act(async () => mockBlur());
    expect(images()).toHaveLength(0);
});

test('no muestra la foto cuando la API deniega el acceso', async () => {
    global.fetch.mockResolvedValue(response(404, { message: 'No disponible' }));
    await open();
    await ReactTestRenderer.act(async () => view());
    expect(images()).toHaveLength(0);
    expect(renderer.root.findByProps({ accessibilityRole: 'alert' }).props.children).toBe('Smayta.cargoPhoto.unavailable');
});

test('una respuesta tardía no repone la imagen después de salir', async () => {
    let finish;
    global.fetch.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await open();
    await ReactTestRenderer.act(async () => view());
    await ReactTestRenderer.act(async () => mockBlur());
    await ReactTestRenderer.act(async () => finish(response(200, { jpeg })));
    expect(images()).toHaveLength(0);
});

test('sin sesión del conductor no consulta la foto', async () => {
    await clearSmaytaToken();
    await open();
    await ReactTestRenderer.act(async () => view());
    expect(global.fetch).not.toHaveBeenCalled();
    expect(images()).toHaveLength(0);
    expect(renderer.root.findByProps({ accessibilityRole: 'alert' }).props.children).toBe('Smayta.cargoPhoto.account');
});
