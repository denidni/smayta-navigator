import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Linking, Platform, Share, Text as NativeText } from 'react-native';
import SmaytaSafetyScreen from '../src/screens/SmaytaSafetyScreen';
import SmaytaContactsScreen from '../src/screens/SmaytaContactsScreen';
import SmaytaHelpScreen from '../src/screens/SmaytaHelpScreen';
import SmaytaAlertsScreen from '../src/screens/SmaytaAlertsScreen';
import SmaytaPermissionsScreen from '../src/screens/SmaytaPermissionsScreen';
import { request } from 'react-native-permissions';
import { getSmaytaToken, smayta, SmaytaApiError } from '../src/utils/smayta-api';
import { cleanPhone, getContacts, isDriving, saveContacts, validPhone } from '../src/utils/smayta-safety';
import { alertPref, setAlertPref, store } from '../src/utils/smayta-local';
import { speak, stopSpeaking } from '../src/utils/smayta-voice';

let mockFocused = true;
const mockNavigation = { navigate: jest.fn(), goBack: jest.fn(), isFocused: () => mockFocused };
let mockLang = 'es';
let mockCountry = 'es';
let mockLocation = {};
let mockOrders = [];
const mockToast = { success: jest.fn(), error: jest.fn() };
const mockTts = { getInitStatus: jest.fn(), setDucking: jest.fn(), setDefaultLanguage: jest.fn(), speak: jest.fn(), stop: jest.fn() };
const mockPermissions = {};

jest.mock('@iternio/react-native-tts', () => ({
    __esModule: true,
    get default() {
        return mockTts;
    },
}));
jest.mock('react-native-permissions', () => ({
    PERMISSIONS: { IOS: { LOCATION_WHEN_IN_USE: 'loc', LOCATION_ALWAYS: 'always', CAMERA: 'cam', PHOTO_LIBRARY: 'photo' }, ANDROID: { ACCESS_FINE_LOCATION: 'loc', CAMERA: 'cam' } },
    RESULTS: { GRANTED: 'granted', LIMITED: 'limited', BLOCKED: 'blocked', DENIED: 'denied', UNAVAILABLE: 'unavailable' },
    check: async (p) => mockPermissions[p] ?? 'denied',
    checkNotifications: async () => ({ status: mockPermissions.notifications ?? 'denied' }),
    request: jest.fn(async (p) => (mockPermissions[p] = 'granted')),
    requestNotifications: jest.fn(async () => ({ status: (mockPermissions.notifications = 'granted') })),
}));
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    useIsFocused: () => mockFocused,
    useFocusEffect: (effect) => require('react').useEffect(() => (mockFocused ? effect() : undefined), [effect, mockFocused]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: () => null }));
jest.mock('../src/utils', () => ({ config: () => mockCountry }));
jest.mock('../src/utils/toast', () => ({ toast: { success: (m) => mockToast.success(m), error: (m) => mockToast.error(m) } }));
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ driver: { id: 'driver_1' } }) }));
jest.mock('../src/contexts/LocationContext', () => ({ useLocation: () => ({ location: mockLocation }) }));
jest.mock('../src/contexts/OrderManagerContext', () => ({ useOrderManager: () => ({ allActiveOrders: mockOrders }) }));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: () => '' }));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => mockLang,
    translate: (key, vars = {}) => {
        const text = key.split('.').reduce((value, part) => value?.[part], require(`../translations/${mockLang}.json`));
        return Object.entries(vars).reduce((out, [name, value]) => out.replace(`{{${name}}}`, value), text ?? `[missing ${key}]`);
    },
}));
jest.mock('../src/utils/smayta-api', () => {
    class SmaytaApiError extends Error {
        constructor(status, code) {
            super('error');
            this.status = status;
            this.code = code;
        }
    }
    return { SmaytaApiError, getSmaytaToken: jest.fn(), smayta: { seguridad: jest.fn(), compartirViaje: jest.fn(), dejarDeCompartir: jest.fn(), pedirAyuda: jest.fn() } };
});
jest.mock('../src/components/SmaytaUi', () => {
    const { Pressable, Text, TextInput } = require('react-native');
    return {
        BigButton: ({ title, onPress, disabled }) => (
            <Pressable onPress={onPress} testID={title} disabled={disabled}>
                <Text>{title}</Text>
            </Pressable>
        ),
        Field: ({ label, hint, ...props }) => <TextInput {...props} />,
        smaytaErrorMessage: () => 'Sin conexión',
    };
});
jest.mock('tamagui', () => {
    const { Text, TextInput, View } = require('react-native');
    return { Text, TextArea: TextInput, XStack: View, YStack: View, useTheme: () => ({}) };
});

const safety = (trip = {}, help = []) => ({
    trip: {
        id: 'v1',
        reference: 'SGO-000123',
        state: 'in_transit',
        shareable: true,
        shared_until: null,
        steps: [
            { state: 'assigned', at: '2026-12-24T08:50:00Z' },
            { state: 'in_transit', at: '2026-12-24T09:00:00Z' },
        ],
        ...trip,
    },
    help,
});
const order = (id) => ({ id, getAttribute: () => `T-${id}` });
const at = (speed = 0, ago = 0) => ({ coords: { latitude: 36.7538, longitude: 3.0588, speed }, timestamp: new Date(Date.now() - ago).toISOString() });
const textOf = (tree) =>
    tree.root
        .findAllByType(NativeText)
        .map((node) => [node.props.children].flat().join(''))
        .join('\n');
const trees = [];
async function render(element) {
    let tree;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(element);
    });
    trees.push(tree);
    return tree;
}
const byId = (tree, id) => tree.root.findAll((n) => n.props.testID === id && (n.props.onPress || n.props.onChangeText))[0];
const press = (tree, id) => ReactTestRenderer.act(async () => byId(tree, id).props.onPress());
const type = (tree, id, value) => ReactTestRenderer.act(async () => byId(tree, id).props.onChangeText(value));

let open;
beforeEach(() => {
    jest.clearAllMocks();
    store.clearAll();
    Object.keys(mockPermissions).forEach((key) => delete mockPermissions[key]);
    mockLang = 'es';
    mockCountry = 'es';
    mockFocused = true;
    mockLocation = at();
    mockOrders = [order('order_1')];
    getSmaytaToken.mockReturnValue('token');
    smayta.seguridad.mockResolvedValue(safety());
    Object.values(mockTts).forEach((fn) => fn.mockResolvedValue(true));
    open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => ReactTestRenderer.act(async () => trees.splice(0).forEach((tree) => tree.unmount())));

describe('emergencias', () => {
    it('cada país tiene sus números y abren el teléfono sin red ni cuenta', async () => {
        getSmaytaToken.mockReturnValue(null);
        const es = await render(<SmaytaSafetyScreen />);
        expect(textOf(es)).toContain('Smayta no es un servicio de emergencias');
        await press(es, 'emergency-all');
        expect(open).toHaveBeenLastCalledWith('tel:112');
        expect(smayta.seguridad).not.toHaveBeenCalled();

        mockCountry = 'dz';
        const dz = await render(<SmaytaSafetyScreen />);
        expect(byId(dz, 'emergency-all')).toBeUndefined();
        for (const [key, number] of [
            ['gendarmerie', '1055'],
            ['police', '1548'],
            ['civil', '1021'],
        ]) {
            await press(dz, `emergency-${key}`);
            expect(open).toHaveBeenLastCalledWith(`tel:${number}`);
        }
    });

    it('si el teléfono no se abre, dice el número', async () => {
        open.mockRejectedValue(new Error('no'));
        await press(await render(<SmaytaSafetyScreen />), 'emergency-all');
        expect(mockToast.error).toHaveBeenCalledWith('No se ha podido abrir el teléfono. Marca el 112.');
    });

    it('enseña dónde está con su hora, y avisa si no lo sabe', async () => {
        expect(textOf(await render(<SmaytaSafetyScreen />))).toMatch(/36\.75380, 3\.05880\nTu posición a las \d\d:\d\d/);
        mockLocation = {};
        expect(textOf(await render(<SmaytaSafetyScreen />))).toContain('El teléfono no sabe dónde estás');
    });
});

describe('contactos de emergencia', () => {
    it('se guardan solo en el teléfono, por conductor, como mucho tres y sin repetir', async () => {
        const tree = await render(<SmaytaContactsScreen />);
        const add = async (name, phone) => {
            await type(tree, 'contact-name', name);
            await type(tree, 'contact-phone', phone);
            await press(tree, 'Guardar contacto');
        };
        await add('', '600');
        expect(textOf(tree)).toContain('Escribe el nombre.');
        await add('Eva', '12');
        expect(textOf(tree)).toContain('Escribe un teléfono válido.');
        await add('Eva', '+34 600 11 22 33');
        await add('Eva otra vez', '0034600112233');
        expect(textOf(tree)).toContain('Ese teléfono ya está guardado.');
        await add('Luis', '0550 12 34 56');
        await add('Nadia', '0661000000');
        expect(getContacts('driver_1')).toEqual([
            { name: 'Eva', phone: '+34600112233' },
            { name: 'Luis', phone: '0550123456' },
            { name: 'Nadia', phone: '0661000000' },
        ]);
        expect(byId(tree, 'contact-name')).toBeUndefined();
        expect(getContacts('driver_2')).toEqual([]);
        await press(tree, 'remove-0550123456');
        expect(getContacts('driver_1')).toHaveLength(2);
        expect(byId(tree, 'contact-name')).toBeTruthy();
    });

    it('el SMS lleva dónde está, y se escribe como pide cada sistema', async () => {
        saveContacts('driver_1', [{ name: 'Eva', phone: '+34600112233' }]);
        const tree = await render(<SmaytaSafetyScreen />);
        await press(tree, 'call-+34600112233');
        expect(open).toHaveBeenLastCalledWith('tel:+34600112233');
        const os = Platform.OS;
        const body = encodeURIComponent('Necesito ayuda. Estoy aquí: https://www.google.com/maps?q=36.75380,3.05880');
        try {
            Platform.OS = 'android';
            await press(tree, 'sms-+34600112233');
            expect(open).toHaveBeenLastCalledWith(`sms:+34600112233?body=${body}`);
            Platform.OS = 'ios';
            await press(tree, 'sms-+34600112233');
            expect(open).toHaveBeenLastCalledWith(`sms:+34600112233&body=${body}`);
        } finally {
            Platform.OS = os;
        }
    });

    it('limpia y comprueba teléfonos', () => {
        expect(cleanPhone('00213 (0)550-12')).toBe('+213055012');
        expect(['112', '+', 'abc', ''].some(validPhone)).toBe(false);
        expect(validPhone('+213 550 12 34 56')).toBe(true);
    });
});

describe('este viaje', () => {
    it('comparte el enlace, dice hasta cuándo y deja de compartir', async () => {
        const share = jest.spyOn(Share, 'share').mockResolvedValue({});
        smayta.compartirViaje.mockResolvedValue({ url: 'https://smayta.es/viaje/abc', expires_at: '2026-12-25T09:00:00Z' });
        const tree = await render(<SmaytaSafetyScreen route={{ params: { order: 'order_1' } }} />);
        expect(smayta.seguridad).toHaveBeenCalledWith('order_1');
        for (const part of ['SGO-000123', 'Pasos del viaje', 'Aceptado', 'En marcha', 'No ve al cliente ni su dirección']) expect(textOf(tree)).toContain(part);
        smayta.seguridad.mockResolvedValue(safety({ shared_until: '2026-12-25T09:00:00Z' }));
        await press(tree, 'Compartir viaje');
        expect(share).toHaveBeenCalledWith({ message: 'Sigue mi viaje con SmaytaGo: https://smayta.es/viaje/abc' });
        expect(textOf(tree)).toContain('Lo estás compartiendo');
        smayta.seguridad.mockResolvedValue(safety());
        await press(tree, 'Dejar de compartir');
        expect(smayta.dejarDeCompartir).toHaveBeenCalledWith('order_1');
        expect(textOf(tree)).not.toContain('Lo estás compartiendo');
    });

    it('con varios viajes se elige cuál, y uno terminado no se comparte', async () => {
        mockOrders = [order('order_1'), order('order_2')];
        smayta.seguridad.mockImplementation(async (id) => safety(id === 'order_2' ? { reference: 'SGO-DOS', state: 'delivered', shareable: false } : {}));
        const tree = await render(<SmaytaSafetyScreen />);
        await press(tree, 'trip-order_2');
        expect(textOf(tree)).toContain('SGO-DOS');
        expect(textOf(tree)).toContain('no se puede compartir');
        expect(byId(tree, 'Compartir viaje')).toBeUndefined();
    });

    it('sin red, con un servidor antiguo o sin cuenta siguen las emergencias', async () => {
        smayta.seguridad.mockRejectedValue(new SmaytaApiError(0));
        const offline = await render(<SmaytaSafetyScreen />);
        expect(textOf(offline)).toContain('Sin conexión');
        expect(byId(offline, 'emergency-all')).toBeTruthy();
        smayta.seguridad.mockRejectedValue(new SmaytaApiError(404));
        expect(textOf(await render(<SmaytaSafetyScreen />))).toContain('aún no están disponibles en tu país');
        getSmaytaToken.mockReturnValue(null);
        const out = await render(<SmaytaSafetyScreen />);
        await press(out, 'Entrar con mi cuenta de Smayta');
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaAccount', { goal: 'safety' });
    });

    it.each(['es', 'dz'])('%s: sin viaje no hay nada que compartir y la ayuda es general', async (country) => {
        mockCountry = country;
        mockOrders = [];
        // El servidor no elige un viaje por su cuenta: sin pedido, contesta sin viaje.
        smayta.seguridad.mockResolvedValue({ trip: null, help: [] });
        const tree = await render(<SmaytaSafetyScreen />);
        expect(smayta.seguridad).toHaveBeenCalledWith(null);
        expect(textOf(tree)).toContain('No tienes ningún viaje en curso.');
        expect(textOf(tree)).not.toContain('SGO-');
        for (const id of ['Compartir viaje', 'Dejar de compartir', 'Ayuda con este viaje']) expect(byId(tree, id)).toBeUndefined();
        await press(tree, 'Pedir ayuda');
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaHelp', { order: null, reference: null });
    });

    it.each(['es', 'dz'])('%s: abierta desde un viaje, funciona aunque la lista de viajes esté vacía', async (country) => {
        mockCountry = country;
        mockOrders = [];
        jest.spyOn(Share, 'share').mockResolvedValue({});
        smayta.compartirViaje.mockResolvedValue({ url: 'https://smayta.es/viaje/abc', expires_at: '2026-12-25T09:00:00Z' });
        const tree = await render(<SmaytaSafetyScreen route={{ params: { order: 'order_9' } }} />);
        expect(smayta.seguridad).toHaveBeenCalledWith('order_9');
        await press(tree, 'Compartir viaje');
        expect(smayta.compartirViaje).toHaveBeenCalledWith('order_9');
        await press(tree, 'Ayuda con este viaje');
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaHelp', { order: 'order_9', reference: 'SGO-000123' });
    });

    const focus = (tree, on) => {
        mockFocused = on;
        return ReactTestRenderer.act(async () => tree.update(<SmaytaSafetyScreen />));
    };

    it.each(['es', 'dz'])('%s: al volver con otra cuenta no quedan las ayudas de la anterior, ni mientras carga ni si falla', async (country) => {
        mockCountry = country;
        mockOrders = [];
        const help = { id: 'a1', kind: 'other', detail: 'Detalle privado', status: 'closed', answer: 'Respuesta privada', created_at: '2026-12-24T09:00:00Z', closed_at: null };
        smayta.seguridad.mockResolvedValue({ trip: null, help: [help] });
        const tree = await render(<SmaytaSafetyScreen />);
        expect(textOf(tree)).toContain('Detalle privado');
        await focus(tree, false);
        getSmaytaToken.mockReturnValue('otra');
        let fail;
        smayta.seguridad.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
        await focus(tree, true);
        expect(textOf(tree)).not.toContain('privad');
        await ReactTestRenderer.act(async () => fail(new SmaytaApiError(0)));
        expect(textOf(tree)).toContain('Sin conexión');
        expect(textOf(tree)).not.toContain('privad');
    });

    it.each([
        ['es', 'https://smayta.es/viaje/abc'],
        ['dz', 'https://smayta.dz/viaje/abc'],
    ])('%s: si sale de Seguridad mientras se crea el enlace, no se abre nada después', async (country, url) => {
        mockCountry = country;
        const share = jest.spyOn(Share, 'share').mockResolvedValue({});
        let finish;
        smayta.compartirViaje.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        const tree = await render(<SmaytaSafetyScreen />);
        await ReactTestRenderer.act(async () => void byId(tree, 'Compartir viaje').props.onPress());
        await focus(tree, false);
        smayta.seguridad.mockClear();
        await ReactTestRenderer.act(async () => finish({ url }));
        expect(share).not.toHaveBeenCalled();
        expect(smayta.seguridad).not.toHaveBeenCalled();
        // Al volver, el botón funciona otra vez.
        await focus(tree, true);
        smayta.compartirViaje.mockResolvedValue({ url });
        await press(tree, 'Compartir viaje');
        expect(share).toHaveBeenCalledTimes(1);
    });

    it.each(['es', 'dz'])('%s: si vuelve con lo anterior aún en marcha, puede compartir, y lo anterior no toca lo nuevo', async (country) => {
        mockCountry = country;
        const share = jest.spyOn(Share, 'share').mockResolvedValue({});
        const waiting = [];
        smayta.compartirViaje.mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
        const tree = await render(<SmaytaSafetyScreen />);
        const tap = () => ReactTestRenderer.act(async () => void byId(tree, 'Compartir viaje').props.onPress());
        await tap();
        await focus(tree, false);
        await focus(tree, true);
        await tap();
        expect(waiting).toHaveLength(2);
        await ReactTestRenderer.act(async () => waiting[0]({ url: 'https://smayta.es/viaje/vieja' }));
        expect(share).not.toHaveBeenCalled();
        // La nueva sigue en marcha: otra pulsación no crea un tercer enlace.
        await tap();
        expect(waiting).toHaveLength(2);
        await ReactTestRenderer.act(async () => waiting[1]({ url: 'https://smayta.es/viaje/nueva' }));
        expect(share).toHaveBeenCalledTimes(1);
        expect(share.mock.calls[0][0].message).toContain('viaje/nueva');
    });

    it.each(['es', 'dz'])('%s: si la sesión se cierra mientras espera, no se abre ni avisa de nada', async (country) => {
        mockCountry = country;
        const share = jest.spyOn(Share, 'share').mockResolvedValue({});
        for (const [method, button, shared_until] of [
            ['compartirViaje', 'Compartir viaje', null],
            ['dejarDeCompartir', 'Dejar de compartir', '2026-12-25T09:00:00Z'],
        ]) {
            getSmaytaToken.mockReturnValue('token');
            smayta.seguridad.mockResolvedValue(safety({ shared_until }));
            let finish;
            smayta[method].mockReturnValue(new Promise((resolve) => (finish = resolve)));
            const tree = await render(<SmaytaSafetyScreen />);
            await ReactTestRenderer.act(async () => void byId(tree, button).props.onPress());
            getSmaytaToken.mockReturnValue(null);
            await ReactTestRenderer.act(async () => finish({ url: 'https://smayta.es/viaje/abc' }));
            expect(textOf(tree)).toContain('Entrar con mi cuenta de Smayta');
        }
        expect(share).not.toHaveBeenCalled();
        expect(mockToast.success).not.toHaveBeenCalled();
        expect(mockToast.error).not.toHaveBeenCalled();
    });

    it('si el viaje elegido termina y queda otro, se puede elegir el que queda', async () => {
        mockOrders = [order('order_1'), order('order_2')];
        smayta.seguridad.mockImplementation(async (id) => safety({ reference: id === 'order_2' ? 'SGO-DOS' : 'SGO-UNO' }));
        for (const props of [{}, { route: { params: { order: 'order_1' } } }]) {
            mockOrders = [order('order_1'), order('order_2')];
            const tree = await render(<SmaytaSafetyScreen {...props} />);
            // Tocar el que ya está elegido no borra lo cargado.
            await press(tree, 'trip-order_1');
            expect(textOf(tree)).toContain('SGO-UNO');
            mockOrders = [order('order_2')];
            await ReactTestRenderer.act(async () => tree.update(<SmaytaSafetyScreen {...props} />));
            // No cambia de viaje por su cuenta.
            expect(textOf(tree)).toContain('SGO-UNO');
            await press(tree, 'trip-order_2');
            expect(textOf(tree)).toContain('SGO-DOS');
            expect(byId(tree, 'trip-order_2')).toBeUndefined();
        }
    });

    it('si sale mientras deja de compartir, no avisa después', async () => {
        smayta.seguridad.mockResolvedValue(safety({ shared_until: '2026-12-25T09:00:00Z' }));
        const results = [];
        smayta.dejarDeCompartir.mockImplementation(() => new Promise((resolve, reject) => results.push({ resolve, reject })));
        const tree = await render(<SmaytaSafetyScreen />);
        for (const end of ['resolve', 'reject']) {
            await ReactTestRenderer.act(async () => void byId(tree, 'Dejar de compartir').props.onPress());
            await focus(tree, false);
            await ReactTestRenderer.act(async () => results.pop()[end]());
            await focus(tree, true);
        }
        expect(smayta.dejarDeCompartir).toHaveBeenCalledTimes(2);
        expect(mockToast.success).not.toHaveBeenCalled();
        expect(mockToast.error).not.toHaveBeenCalled();
    });

    it('si cambia de viaje mientras se comparte el otro, se queda el elegido', async () => {
        jest.spyOn(Share, 'share').mockResolvedValue({});
        mockOrders = [order('order_1'), order('order_2')];
        smayta.seguridad.mockImplementation(async (id) => safety({ reference: id === 'order_2' ? 'SGO-DOS' : 'SGO-UNO' }));
        let finish;
        smayta.compartirViaje.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        const tree = await render(<SmaytaSafetyScreen />);
        // Sin esperar: la petición sigue en marcha.
        await ReactTestRenderer.act(async () => void byId(tree, 'Compartir viaje').props.onPress());
        await press(tree, 'trip-order_2');
        expect(textOf(tree)).toContain('SGO-DOS');
        await ReactTestRenderer.act(async () => finish({ url: 'https://smayta.es/viaje/abc' }));
        expect(smayta.seguridad).toHaveBeenLastCalledWith('order_2');
        expect(textOf(tree)).toContain('SGO-DOS');
        expect(textOf(tree)).not.toContain('SGO-UNO');
    });

    it('conduciendo no se escribe, pero se puede llamar y compartir', async () => {
        saveContacts('driver_1', [{ name: 'Eva', phone: '+34600112233' }]);
        mockLocation = at(12);
        const tree = await render(<SmaytaSafetyScreen />);
        expect(textOf(tree)).toContain('Estás conduciendo');
        for (const id of ['edit-contacts', 'Ayuda con este viaje']) expect(byId(tree, id)).toBeUndefined();
        for (const id of ['emergency-all', 'call-+34600112233', 'Compartir viaje']) expect(byId(tree, id)).toBeTruthy();
        expect(byId(await render(<SmaytaHelpScreen />), 'help-detail')).toBeUndefined();
        expect(isDriving(at(12, 5 * 60_000))).toBe(false);
        expect(isDriving(at(1))).toBe(false);
        expect(isDriving({})).toBe(false);
    });
});

describe('ayuda de Smayta', () => {
    it('va con el viaje, y la ubicación solo si la marca', async () => {
        smayta.pedirAyuda.mockResolvedValue({});
        const tree = await render(<SmaytaHelpScreen route={{ params: { order: 'order_1', reference: 'SGO-000123' } }} />);
        expect(textOf(tree)).toContain('SGO-000123');
        expect(byId(tree, 'Enviar a Smayta').props.disabled).toBe(true);
        await press(tree, 'kind-vehicle');
        expect(byId(tree, 'emergency-all')).toBeUndefined();
        await type(tree, 'help-detail', ' Pinchazo ');
        await press(tree, 'Enviar a Smayta');
        expect(smayta.pedirAyuda).toHaveBeenLastCalledWith({ order: 'order_1', kind: 'vehicle', detail: 'Pinchazo', location: null });
        expect(mockNavigation.goBack).toHaveBeenCalled();

        const other = await render(<SmaytaHelpScreen />);
        await press(other, 'kind-accident');
        expect(textOf(other)).toContain('llama primero a emergencias');
        expect(byId(other, 'emergency-all')).toBeTruthy();
        await press(other, 'send-position');
        await press(other, 'Enviar a Smayta');
        expect(smayta.pedirAyuda).toHaveBeenLastCalledWith({ order: null, kind: 'accident', detail: null, location: { lat: 36.7538, lng: 3.0588 } });
    });

    it.each(['es', 'dz'])('%s: si sale mientras se envía, no cierra otra pantalla y al volver está vacía y lista', async (country) => {
        mockCountry = country;
        let finish;
        smayta.pedirAyuda.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        const tree = await render(<SmaytaHelpScreen />);
        await press(tree, 'kind-other');
        await type(tree, 'help-detail', 'Pinchazo');
        await ReactTestRenderer.act(async () => void byId(tree, 'Enviar a Smayta').props.onPress());
        mockFocused = false;
        await ReactTestRenderer.act(async () => finish({}));
        expect(mockToast.success).toHaveBeenCalled();
        expect(mockNavigation.goBack).not.toHaveBeenCalled();

        mockFocused = true;
        await ReactTestRenderer.act(async () => tree.update(<SmaytaHelpScreen />));
        expect(byId(tree, 'help-detail').props.value).toBe('');
        // Sin elegir otro motivo no se puede volver a enviar la misma ayuda.
        expect(byId(tree, 'Enviar a Smayta').props.disabled).toBe(true);
        await press(tree, 'kind-vehicle');
        smayta.pedirAyuda.mockResolvedValue({});
        await press(tree, 'Enviar a Smayta');
        expect(smayta.pedirAyuda).toHaveBeenCalledTimes(2);
        expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
    });

    it('un fallo al enviar no pierde lo escrito, y la respuesta se lee en Seguridad', async () => {
        smayta.pedirAyuda.mockRejectedValue(new SmaytaApiError(0));
        const tree = await render(<SmaytaHelpScreen />);
        await press(tree, 'kind-minor');
        expect(textOf(tree)).toContain('No subas al menor al vehículo');
        await type(tree, 'help-detail', 'Un niño solo');
        await press(tree, 'Enviar a Smayta');
        expect(mockToast.error).toHaveBeenCalledWith('Sin conexión');
        expect(mockNavigation.goBack).not.toHaveBeenCalled();
        expect(byId(tree, 'help-detail').props.value).toBe('Un niño solo');

        const help = { id: 'h', kind: 'vehicle', detail: null, status: 'closed', answer: 'Vamos.', created_at: '2026-12-24T09:00:00Z', closed_at: null };
        smayta.seguridad.mockResolvedValue(safety({}, [help, { ...help, id: 'h2', status: 'open', answer: null }]));
        const text = textOf(await render(<SmaytaSafetyScreen />));
        expect(text).toContain('Smayta: Vamos.');
        expect(text).toContain('Sin contestar todavía');
    });
});

describe('avisos y voz', () => {
    it('la voz viene apagada; al encenderla lee una prueba en el idioma de la app', async () => {
        expect([alertPref('sound'), alertPref('vibration'), alertPref('voice')]).toEqual([true, true, false]);
        expect(await speak('hola')).toBe(false);
        expect(mockTts.speak).not.toHaveBeenCalled();
        mockLang = 'ar';
        // Este teléfono no conoce «ar», pero sí «ar-SA».
        mockTts.setDefaultLanguage.mockImplementation(async (language) => {
            if (language === 'ar') throw new Error('not_found');
        });
        const tree = await render(<SmaytaAlertsScreen />);
        await press(tree, 'pref-voice');
        expect(alertPref('voice')).toBe(true);
        expect(mockTts.setDefaultLanguage).toHaveBeenLastCalledWith('ar-SA');
        expect(mockTts.speak).toHaveBeenCalledWith(require('../translations/ar.json').Smayta.alerts.sample);
    });

    it('sin voz en ese idioma lo dice, y con todo apagado avisa', async () => {
        mockLang = 'fr';
        mockTts.setDefaultLanguage.mockRejectedValue(new Error('lang_missing_data'));
        const tree = await render(<SmaytaAlertsScreen />);
        await press(tree, 'pref-voice');
        expect(tree.root.findAllByProps({ testID: 'no-voice' }).length).toBeGreaterThan(0);
        for (const pref of ['voice', 'sound', 'vibration']) await press(tree, `pref-${pref}`);
        expect(tree.root.findAllByProps({ testID: 'all-off' }).length).toBeGreaterThan(0);
    });

    it('lo que se calla antes de empezar no se lee', async () => {
        setAlertPref('voice', true);
        const said = speak('Viaje para ti');
        stopSpeaking();
        expect(await said).toBe(false);
        expect(mockTts.speak).not.toHaveBeenCalled();
    });
});

describe('permisos del teléfono', () => {
    it('dice para qué es cada uno, pide el que falta y abre los ajustes del bloqueado', async () => {
        Object.assign(mockPermissions, { loc: 'granted', cam: 'blocked' });
        const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
        const tree = await render(<SmaytaPermissionsScreen />);
        const text = textOf(tree);
        for (const part of ['Ubicación', 'Permitido', 'Notificaciones', 'Sin permitir', 'Cámara', 'Sin ella no recibes viajes']) expect(text).toContain(part);
        await press(tree, 'act-notifications');
        expect(mockPermissions.notifications).toBe('granted');
        expect(settings).not.toHaveBeenCalled();
        await press(tree, 'act-camera');
        expect(settings).toHaveBeenCalledTimes(1);
    });

    it('en Android, un permiso bloqueado solo se sabe al pedirlo: lleva a los ajustes y el botón lo dice', async () => {
        const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
        settings.mockClear();
        Object.assign(mockPermissions, { loc: 'granted', notifications: 'granted', always: 'granted', photo: 'granted', cam: 'denied' });
        request.mockResolvedValueOnce('blocked');
        const tree = await render(<SmaytaPermissionsScreen />);
        expect(byId(tree, 'act-camera').props.accessibilityLabel).toBe('Permitir: Cámara');
        await press(tree, 'act-camera');
        expect(settings).toHaveBeenCalledTimes(1);
        expect(byId(tree, 'act-camera').props.accessibilityLabel).toBe('Abrir los ajustes del teléfono: Cámara');
        await press(tree, 'act-camera');
        expect(request).toHaveBeenCalledTimes(1);
        expect(settings).toHaveBeenCalledTimes(2);
    });
});

it.each(['es', 'en', 'fr', 'ar'])('no queda ningún texto sin traducir (%s)', async (lang) => {
    mockLang = lang;
    mockCountry = 'dz';
    saveContacts('driver_1', [{ name: 'Eva', phone: '+34600112233' }]);
    const help = { id: 'h', kind: 'threat', detail: null, status: 'open', answer: null, created_at: '2026-12-24T09:00:00Z', closed_at: null };
    smayta.seguridad.mockResolvedValue(safety({ shared_until: '2026-12-25T09:00:00Z' }, [help]));
    for (const Screen of [SmaytaSafetyScreen, SmaytaContactsScreen, SmaytaHelpScreen, SmaytaAlertsScreen, SmaytaPermissionsScreen]) {
        expect(textOf(await render(<Screen />))).not.toMatch(/missing|\{\{/);
    }
});
