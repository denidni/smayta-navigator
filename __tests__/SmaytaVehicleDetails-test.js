import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TextInput } from 'react-native';
import SmaytaDriverScreen from '../src/screens/SmaytaDriverScreen';
import { smayta } from '../src/utils/smayta-api';

const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    useFocusEffect: (effect) => require('react').useEffect(effect, [effect]),
}));
jest.mock('@react-native-community/datetimepicker', () => () => null);
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: () => null }));
jest.mock('../src/utils', () => ({ config: (_key, fallback) => fallback }));
jest.mock('../src/utils/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../src/utils/localize', () => ({
    getLocale: () => 'es',
    translate: (key) => key.split('.').reduce((value, part) => value?.[part], require('../translations/es.json')) ?? `[missing ${key}]`,
}));
jest.mock('../src/utils/smayta-api', () => ({
    VEHICLE_COLORS: ['white', 'red'],
    getSmaytaToken: () => 'token',
    smaytaWebSignedInUrl: jest.fn(),
    smayta: { transportista: jest.fn(), saveTransportista: jest.fn() },
}));
jest.mock('../src/components/SmaytaUi', () => {
    const React = require('react');
    const { Pressable, Text, TextInput, View } = require('react-native');
    const press = (label, onPress) => (
        <Pressable key={label} accessibilityLabel={label} onPress={onPress}>
            <Text>{label}</Text>
        </Pressable>
    );
    return {
        Card: ({ children }) => <View>{children}</View>,
        BigButton: ({ title, onPress }) => press(title, onPress),
        Chips: ({ options, onChange }) => <View>{options.map((o) => press(o.label, () => onChange(o.value)))}</View>,
        Field: ({ label, ...props }) => <TextInput accessibilityLabel={label} {...props} />,
        pickPhoto: jest.fn(),
        smaytaErrorMessage: String,
    };
});
jest.mock('tamagui', () => {
    const { Pressable, Text, View } = require('react-native');
    const Button = Object.assign(Pressable, { Text });
    return { Button, Checkbox: Object.assign(() => null, { Indicator: View }), Spinner: View, Text, XStack: View, YStack: View };
});

const driver = {
    id: 't1',
    name: 'Luis',
    phone: '+213550000000',
    country: 'DZ',
    vehicle_kind: 'car',
    vehicle_plate: '00001-120-16',
    status: 'active',
    required_documents: [],
    missing_documents: [],
    missing: [],
    documents: [],
    identity: 'approved',
    identity_required: false,
};

async function open(me) {
    smayta.transportista.mockResolvedValue(me);
    smayta.saveTransportista.mockImplementation(async (body) => ({ ...me, ...body }));
    let tree;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(<SmaytaDriverScreen />);
    });
    const field = (label) => tree.root.findAllByType(TextInput).find((n) => n.props.accessibilityLabel === label);
    const button = (label) => tree.root.findAll((n) => n.props.accessibilityLabel === label && n.props.onPress)[0];
    const act = (fn) => ReactTestRenderer.act(async () => fn());
    // «Guardar» del vehículo: el primero de la pantalla.
    return { field, act, press: (label) => act(() => button(label).props.onPress()) };
}

describe('marca, modelo y color del vehículo', () => {
    beforeEach(() => jest.clearAllMocks());

    it('se guardan con la matrícula', async () => {
        const { field, act, press } = await open({ ...driver, vehicle_model: null, vehicle_color: null });
        await act(() => field('Marca y modelo').props.onChangeText(' Renault Symbol '));
        await press('Blanco');
        await press('Guardar');
        expect(smayta.saveTransportista).toHaveBeenCalledWith({
            vehicle_kind: 'car',
            vehicle_plate: '00001-120-16',
            vehicle_model: 'Renault Symbol',
            vehicle_color: 'white',
        });
    });

    it('con un servidor antiguo no se piden ni se mandan', async () => {
        const { field, act, press } = await open(driver);
        expect(field('Marca y modelo')).toBeUndefined();
        await act(() => field('Matrícula').props.onChangeText('00002-120-16'));
        await press('Guardar');
        expect(smayta.saveTransportista).toHaveBeenCalledWith({ vehicle_kind: 'car', vehicle_plate: '00002-120-16' });
    });
});
