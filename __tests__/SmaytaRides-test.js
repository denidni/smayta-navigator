import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Alert, Text as NativeText, Vibration } from 'react-native';
import SmaytaRidesScreen from '../src/screens/SmaytaRidesScreen';
import { smayta, SmaytaApiError } from '../src/utils/smayta-api';
import { toast } from '../src/utils/toast';
import { alertNewRides, positionOf, rideErrorKey, stepRidePrice } from '../src/utils/smayta-rides';

const mockNavigation = { navigate: jest.fn() };
const mockPlace = { currentPosition: jest.fn(async () => ({ coords: { latitude: 36.75, longitude: 3.06 } })) };
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    useFocusEffect: (effect) => require('react').useEffect(effect, [effect]),
}));
jest.mock('../src/contexts/LocationContext', () => ({ useLocation: () => mockPlace }));
jest.mock('../src/utils/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => 'es',
    translate: (key, vars = {}) => {
        const text = key.split('.').reduce((value, part) => value?.[part], require('../translations/es.json'));
        return Object.entries(vars).reduce((out, [name, value]) => out.replace(`{{${name}}}`, value), text ?? `[missing ${key}]`);
    },
}));
jest.mock('../src/utils/smayta-order', () => ({ formatMoney: (amount, currency) => `${amount} ${currency}`, navigateTo: jest.fn() }));
jest.mock('../src/utils/smayta-api', () => {
    class SmaytaApiError extends Error {
        constructor(status, message, code) {
            super(message);
            this.status = status;
            this.code = code;
        }
    }
    return {
        SmaytaApiError,
        getSmaytaToken: () => 'token',
        smayta: { rides: jest.fn(), ridesOnline: jest.fn(), offerRide: jest.fn(), withdrawRideOffer: jest.fn(), rideStep: jest.fn(), saveTransportista: jest.fn(async () => ({})) },
    };
});
jest.mock('../src/components/SmaytaUi', () => {
    const React = require('react');
    const { Pressable, Text, TextInput, View } = require('react-native');
    return {
        Card: ({ children }) => <View>{children}</View>,
        BigButton: ({ title, onPress, disabled }) => (
            <Pressable onPress={onPress} disabled={disabled} accessibilityLabel={title}>
                <Text>{title}</Text>
            </Pressable>
        ),
        Field: ({ label, ...props }) => <TextInput accessibilityLabel={label} {...props} />,
        HelpButton: ({ about }) => <Text>{`? ${about}`}</Text>,
        smaytaErrorMessage: String,
    };
});
jest.mock('tamagui', () => {
    const { Text, View } = require('react-native');
    return { Spinner: View, Text, XStack: View, YStack: View };
});

const from = { address_1: '12 rue Mohamed Loubad', postal_code: '16016', city: 'Hydra', lat: 36.74, lng: 3.03 };
const base = {
    id: 'v1',
    from,
    to: { ...from, address_1: 'Aéroport', city: 'Dar El Beida' },
    people: 2,
    note: null,
    km: 22,
    minutes: 54,
    price: 1000,
    currency_code: 'dzd',
    passenger: 'Ana',
};
const request = { ...base, status: 'buscando', max_price: 1500, pickup_km: 2.1, pickup_minutes: 6, my_offer: null };
const ride = (status) => ({ ...base, status, phone: '+213550000001', commission: 100 });
const panel = (x = {}) => ({ enabled: true, missing: [], online: false, ride: null, requests: [], ...x });

let tree;
async function render(data) {
    smayta.rides.mockResolvedValue(data);
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(<SmaytaRidesScreen />);
    });
}
const text = () =>
    tree.root
        .findAllByType(NativeText)
        .map((node) => [node.props.children].flat().join(''))
        .join('\n');
const press = (label) =>
    ReactTestRenderer.act(async () => {
        await tree.root.findAll((n) => n.props.accessibilityLabel === label && n.props.onPress)[0].props.onPress();
        await new Promise((done) => setTimeout(done, 5));
    });

describe('pasajeros', () => {
    beforeEach(() => jest.clearAllMocks());
    afterEach(() => ReactTestRenderer.act(() => tree?.unmount()));

    it('cerrado o sin algo del alta, dice qué falta y adónde ir', async () => {
        await render(panel({ enabled: false }));
        expect(text()).toContain('todavía no están abiertos');
        await ReactTestRenderer.act(() => tree.unmount());
        await render(panel({ missing: ['saldo'] }));
        expect(text()).toContain('Saldo suficiente para la comisión');
        await press('Ir a mi saldo');
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaWallet');
        expect(text()).not.toContain('missing');
    });

    it('sin perfil de taxi lo elige aquí, después de avisarle', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
        await render(panel({ missing: ['perfil', 'documentos'] }));
        await press('Usar mi perfil de taxi');
        expect(smayta.saveTransportista).not.toHaveBeenCalled();
        await ReactTestRenderer.act(async () => alert.mock.calls[0][2][1].onPress());
        expect(smayta.saveTransportista).toHaveBeenCalledWith({ work_profile: 'dz_taxi' });
        expect(mockNavigation.navigate).toHaveBeenCalledWith('SmaytaDriver');
        alert.mockRestore();
    });

    it('se conecta con su posición, pide más y manda la oferta', async () => {
        await render(panel());
        smayta.ridesOnline.mockResolvedValue(panel({ online: true, requests: [request] }));
        smayta.rides.mockResolvedValue(panel({ online: true, requests: [request] }));
        await press('Conectarme');
        expect(smayta.ridesOnline).toHaveBeenCalledWith({ lat: 36.75, lng: 3.06 });
        expect(text()).toContain('Recogida: 12 rue Mohamed Loubad, Hydra');
        expect(text()).toContain('Aceptar 1000 DZD');
        await press('Subir el precio');
        smayta.offerRide.mockResolvedValue(panel({ online: true, requests: [{ ...request, my_offer: { id: 'o1', price: 1050 } }] }));
        smayta.rides.mockResolvedValue(panel({ online: true, requests: [{ ...request, my_offer: { id: 'o1', price: 1050 } }] }));
        await press('Pedir 1050 DZD');
        expect(smayta.offerRide).toHaveBeenCalledWith('v1', 1050);
        expect(text()).toContain('Le has ofrecido 1050 DZD');
        expect(text()).not.toContain('missing');
    });

    it('con la red más lenta que la consulta de cada poco, enseña la respuesta y no las acumula', async () => {
        jest.useFakeTimers();
        const wait = (ms) => ReactTestRenderer.act(async () => jest.advanceTimersByTimeAsync(ms));
        smayta.rides.mockImplementation(() => new Promise((done) => setTimeout(() => done(panel({ enabled: false })), 12000)));
        await ReactTestRenderer.act(async () => {
            tree = ReactTestRenderer.create(<SmaytaRidesScreen />);
        });
        await wait(11000);
        expect(smayta.rides).toHaveBeenCalledTimes(1);
        await wait(2000);
        expect(text()).toContain('todavía no están abiertos');
        await wait(5000);
        expect(smayta.rides).toHaveBeenCalledTimes(2);
        jest.useRealTimers();
    });

    it('conectado, manda la posición cada poco aunque el GPS tarde, y no tras desconectarse', async () => {
        jest.useFakeTimers();
        const wait = (ms) => ReactTestRenderer.act(async () => jest.advanceTimersByTimeAsync(ms));
        let found;
        mockPlace.currentPosition.mockImplementation(() => new Promise((done) => (found = done)));
        smayta.ridesOnline.mockResolvedValue(panel({ online: true }));
        await render(panel({ online: true }));
        await wait(12000);
        expect(mockPlace.currentPosition).toHaveBeenCalledTimes(1);
        expect(mockPlace.currentPosition).not.toHaveBeenCalledWith(true);
        expect(smayta.ridesOnline).not.toHaveBeenCalled();
        found({ coords: { latitude: 36.8, longitude: 3.1 } });
        await wait(5000);
        expect(smayta.ridesOnline).toHaveBeenCalledWith({ lat: 36.8, lng: 3.1 }, true);
        smayta.ridesOnline.mockClear();
        await wait(20000);
        smayta.rides.mockResolvedValue(panel());
        await wait(5000);
        found({ coords: { latitude: 36.9, longitude: 3.2 } });
        await wait(10000);
        expect(smayta.ridesOnline).not.toHaveBeenCalled();
        jest.useRealTimers();
        mockPlace.currentPosition.mockImplementation(async () => ({ coords: { latitude: 36.75, longitude: 3.06 } }));
    });

    it('no manda una posición que se ha quedado vieja esperando', async () => {
        jest.useFakeTimers();
        const wait = (ms) => ReactTestRenderer.act(async () => jest.advanceTimersByTimeAsync(ms));
        smayta.ridesOnline.mockResolvedValue(panel({ online: true }));
        mockPlace.currentPosition.mockImplementation(async () => ({ timestamp: new Date(Date.now() - 119000).toISOString(), coords: { latitude: 36.8, longitude: 3.1 } }));
        await render(panel({ online: true }));
        await wait(12000);
        expect(mockPlace.currentPosition).toHaveBeenCalled();
        expect(smayta.ridesOnline).not.toHaveBeenCalled();
        jest.useRealTimers();
        mockPlace.currentPosition.mockImplementation(async () => ({ coords: { latitude: 36.75, longitude: 3.06 } }));
    });

    it('sin posición no se conecta y lo dice', async () => {
        mockPlace.currentPosition.mockResolvedValueOnce(null);
        await render(panel());
        await press('Conectarme');
        expect(smayta.ridesOnline).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('No tenemos tu posición'));
    });

    it('lleva el viaje: llega, pide el código, empieza, termina', async () => {
        await render(panel({ ride: ride('acordado') }));
        expect(text()).toContain('Ana te ha elegido');
        smayta.rideStep.mockResolvedValue(ride('llegado'));
        smayta.rides.mockResolvedValue(panel({ ride: ride('llegado') }));
        await press('He llegado');
        expect(smayta.rideStep).toHaveBeenLastCalledWith('v1', { step: 'arrived' });
        await ReactTestRenderer.act(async () => tree.root.findAll((n) => n.props.accessibilityLabel === '4 cifras' && n.props.onChangeText)[0].props.onChangeText('12a34'));
        smayta.rideStep.mockRejectedValueOnce(new SmaytaApiError(400, 'x', 'ride_code'));
        await press('Empezar el viaje');
        expect(smayta.rideStep).toHaveBeenLastCalledWith('v1', { step: 'start', code: '1234' });
        expect(toast.error).toHaveBeenCalledWith('El código no es correcto. Pídeselo otra vez al pasajero.');
        smayta.rides.mockResolvedValue(panel({ ride: ride('en_curso') }));
        await press('Empezar el viaje');
        expect(text()).toContain('En viaje con Ana');
        expect(text()).not.toContain('Cancelar el viaje');
        await press('Terminar y cobrar 1000 DZD');
        expect(smayta.rideStep).toHaveBeenLastCalledWith('v1', { step: 'finish' });
    });

    it('cancelar pide confirmación', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
        await render(panel({ ride: ride('llegado') }));
        await press('Cancelar el viaje');
        expect(smayta.rideStep).not.toHaveBeenCalled();
        await ReactTestRenderer.act(async () => alert.mock.calls[0][2][1].onPress());
        expect(smayta.rideStep).toHaveBeenCalledWith('v1', { step: 'cancel' });
    });
});

describe('reglas', () => {
    it('el precio va de 50 en 50 entre lo que ofrece el pasajero y el tope', () => {
        const r = { price: 912, max_price: 1368 };
        expect([stepRidePrice(912, 1, r), stepRidePrice(950, -1, r), stepRidePrice(1350, 1, r)]).toEqual([950, 912, 1368]);
    });

    it('vibra solo con una solicitud nueva, no al entrar', () => {
        const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined);
        let seen = alertNewRides(null, [{ id: 'a' }]);
        seen = alertNewRides(seen, [{ id: 'a' }]);
        expect(vibrate).not.toHaveBeenCalled();
        alertNewRides(seen, [{ id: 'a' }, { id: 'b' }]);
        expect(vibrate).toHaveBeenCalledTimes(1);
    });

    it('cada fallo y cada texto están en los cuatro idiomas', () => {
        const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
        const [es, ...others] = ['es', 'en', 'fr', 'ar'].map((l) => require(`../translations/${l}.json`).Smayta.rides);
        for (const o of others) expect(keys(o)).toEqual(keys(es));
        for (const code of ['ride_taken', 'ride_code_locked', 'driver_busy', 'driver_saldo', 'driver_alta']) expect(keys(es)).toContain(rideErrorKey(code).replace('Smayta.rides.', ''));
        expect(rideErrorKey('otro')).toBeNull();
        expect(positionOf({ coords: {} })).toBeNull();
    });
});
