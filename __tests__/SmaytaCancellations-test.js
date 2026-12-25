import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text as NativeText } from 'react-native';

const mockApi = { misCancelaciones: jest.fn() };
const mockNavigation = { navigate: jest.fn() };

jest.mock('@react-navigation/native', () => {
    const { useEffect } = require('react');
    return { useNavigation: () => mockNavigation, useFocusEffect: (fn) => useEffect(fn, [fn]) };
});
jest.mock('../src/utils/smayta-api', () => ({ smayta: mockApi, getSmaytaToken: () => 'tok' }));
jest.mock('../src/utils/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../src/utils/localize', () => {
    const en = require('../translations/en.json');
    return { translate: (key, opts = {}) => (key.split('.').reduce((v, p) => v?.[p], en) ?? key).replace(/{{(\w+)}}/g, (_, k) => String(opts[k])) };
});
jest.mock('../src/components/CancelQuestions', () => ({ __esModule: true, default: () => null, when: String }));
jest.mock('../src/components/SmaytaUi', () => {
    const { Pressable, Text } = require('react-native');
    return {
        Field: () => null,
        smaytaErrorMessage: () => 'error',
        BigButton: ({ title, onPress }) => (
            <Pressable testID={title} onPress={onPress}>
                <Text>{title}</Text>
            </Pressable>
        ),
    };
});
jest.mock('tamagui', () => {
    const { Text, View } = require('react-native');
    return { Text, YStack: View };
});

const Cancellations = require('../src/screens/SmaytaCancellationsScreen').default;

const EMPTY = 'You have no cancelled trips';
const UNAVAILABLE = 'We cannot show your cancellations right now';
const text = (r) =>
    r.root
        .findAllByType(NativeText)
        .map((n) => n.props.children)
        .flat(Infinity)
        .join(' ');
const render = async () => {
    let r;
    await ReactTestRenderer.act(async () => {
        r = ReactTestRenderer.create(<Cancellations />);
    });
    return r;
};
const none = { cancelaciones: [], stats: { caused: 0, delivered: 5, rate: 0 } };

describe('mis cancelaciones', () => {
    beforeEach(() => jest.resetAllMocks());

    it('sin cancelaciones lo dice, con las cifras del servidor', async () => {
        mockApi.misCancelaciones.mockResolvedValue(none);
        const shown = text(await render());
        expect(shown).toContain(EMPTY);
        expect(shown).toContain('5');
        expect(shown).not.toContain(UNAVAILABLE);
    });

    it.each([
        ['el servidor no lo tiene', () => mockApi.misCancelaciones.mockResolvedValueOnce(null)],
        ['falla la conexión', () => mockApi.misCancelaciones.mockRejectedValueOnce(new Error('red'))],
    ])('si %s no inventa cifras y deja reintentar', async (_, fail) => {
        fail();
        mockApi.misCancelaciones.mockResolvedValue(none);
        const r = await render();
        expect(text(r)).toContain(UNAVAILABLE);
        expect(text(r)).not.toContain(EMPTY);
        expect(text(r)).not.toMatch(/\d/);
        await ReactTestRenderer.act(async () => r.root.findAll((n) => n.props.testID === 'Retry' && n.props.onPress)[0].props.onPress());
        expect(text(r)).toContain(EMPTY);
        expect(text(r)).not.toContain(UNAVAILABLE);
    });
});
