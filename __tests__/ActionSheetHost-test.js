import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Modal } from 'react-native';
import ActionSheetHost from '../src/components/ActionSheetHost';
import { openActionSheet } from '../src/utils/action-sheet';

jest.mock('tamagui', () => {
    const { Text, View } = require('react-native');
    return { Text, YStack: View };
});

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
