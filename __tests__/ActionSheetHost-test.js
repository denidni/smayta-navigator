import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Modal } from 'react-native';
import ActionSheetHost from '../src/components/ActionSheetHost';
import { openActionSheet } from '../src/utils/action-sheet';
import { themes } from '../tamagui.config';

jest.mock('tamagui', () => {
    const { Text, View } = require('react-native');
    const same = (value) => value;
    return { Text, YStack: View, createTheme: same, createTokens: same, createTamagui: same };
});
jest.mock('react-native-config', () => ({ __esModule: true, default: {} }));
let mockDark = false;
jest.mock('../src/hooks/use-app-theme', () => ({ __esModule: true, default: () => ({ isDarkMode: mockDark }) }));

const options = ['Español', 'Français', 'العربية', 'English', 'Cancelar'];
let tree;
let onSelect;
const act = (action) => ReactTestRenderer.act(async () => void action());
const press = (testID) => act(() => tree.root.findAll((node) => node.props.testID === testID && node.props.onPress)[0].props.onPress());

beforeEach(async () => {
    onSelect = jest.fn();
    await act(() => (tree = ReactTestRenderer.create(<ActionSheetHost />)));
    await act(() => openActionSheet({ options, cancelButtonIndex: 4, onSelect }));
});
afterEach(() => act(() => tree.unmount()));

it('enseña todas las opciones, también a partir de la cuarta', async () => {
    const text = JSON.stringify(tree.toJSON());
    options.forEach((option) => expect(text).toContain(option));
    await press('action-sheet-3');
    expect(onSelect.mock.calls).toEqual([[3]]);
    expect(tree.toJSON()).toBeNull();
});

it('tocar fuera o el botón de atrás es cancelar', async () => {
    await press('action-sheet-backdrop');
    await act(() => openActionSheet({ options, cancelButtonIndex: 4, onSelect }));
    await act(() => tree.root.findByType(Modal).props.onRequestClose());
    expect(onSelect.mock.calls).toEqual([[4], [4]]);
    expect(tree.toJSON()).toBeNull();
});

const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
};

it('la opción de borrar y las demás se leen en todos los temas', async () => {
    for (const [name, theme] of Object.entries(themes)) {
        mockDark = name.startsWith('dark');
        await act(() => openActionSheet({ options: ['Foto', 'Borrar', 'Cancelar'], cancelButtonIndex: 2, destructiveButtonIndex: 1, onSelect }));
        for (const pressed of [false, true]) {
            const rows = [0, 1, 2].map((index) => {
                const row = tree.root.findAll((node) => node.props.testID === `action-sheet-${index}` && typeof node.props.children === 'function')[0].props.children({ pressed });
                const { opacity, bg } = row.props;
                return { opacity, bg, color: row.props.children.props.color };
            });
            rows.forEach(({ opacity, bg, color }) =>
                expect([name, pressed, color, opacity, contrast(theme[color.slice(1)], theme[bg.slice(1)]) >= 4.5]).toEqual([name, pressed, color, undefined, true])
            );
            expect(rows[1].color).not.toBe(rows[0].color);
            expect(rows[1].bg).toBe(pressed ? '$surface' : '$background');
        }
        await press('action-sheet-1');
        expect(onSelect).toHaveBeenLastCalledWith(1);
    }
    mockDark = false;
});
