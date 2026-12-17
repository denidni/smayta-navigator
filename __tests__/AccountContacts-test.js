import React from 'react';
import Renderer from 'react-test-renderer';
const mockContacts = jest.fn();
const mockSend = jest.fn();
const mockConfirm = jest.fn();
jest.mock('@react-navigation/native', () => ({ useFocusEffect: callback => require('react').useEffect(callback, [callback]) }));
jest.mock('../src/utils/localize', () => ({ translate: key => key }));
jest.mock('../src/utils/smayta-api', () => ({
    getSmaytaSessionRevision: () => 1,
    smaytaWebCountry: () => 'es',
    smayta: { accountContacts: mockContacts, sendContactCode: mockSend, confirmContact: mockConfirm },
}));
jest.mock('tamagui', () => {
    const React = require('react');
    return { Input: props => React.createElement('input', props), Text: 'text', YStack: 'stack' };
});
jest.mock('../src/components/SmaytaUi', () => {
    const React = require('react');
    return { BigButton: props => React.createElement('button', props), Card: 'card' };
});
const Contacts = require('../src/components/SmaytaAccountContacts').default;
const verified = { activo: true, telefono: '+34600111222', confirmado: true, correo: { email: 'account@example.invalid', confirmado: true } };

test('no vuelve a ofrecer códigos si los dos contactos de la cuenta ya están verificados', async () => {
    mockContacts.mockResolvedValue(verified);
    let app;
    await Renderer.act(async () => { app = Renderer.create(<Contacts />); });
    expect(app.root.findAllByType('button')).toHaveLength(0);
    await Renderer.act(async () => app.unmount());
});

test('pide el canal nacional del móvil y actualiza el estado al confirmar el código', async () => {
    mockContacts.mockResolvedValueOnce({ ...verified, confirmado: false }).mockResolvedValueOnce(verified);
    mockSend.mockResolvedValue(undefined);
    mockConfirm.mockResolvedValue({ confirmado: true });
    let app;
    await Renderer.act(async () => { app = Renderer.create(<Contacts />); });
    await Renderer.act(async () => app.root.findByType('button').props.onPress());
    expect(mockSend).toHaveBeenCalledWith({ telefono: verified.telefono, pais: 'es' });
    await Renderer.act(async () => app.root.findByType('input').props.onChangeText('١٢٣٤٥٦'));
    const confirmButton = app.root.findAllByType('button').find(node => node.props.title === 'AccountContacts.confirm');
    await Renderer.act(async () => confirmButton.props.onPress());
    expect(mockConfirm).toHaveBeenCalledWith({ telefono: verified.telefono, pais: 'es' }, '123456');
    expect(app.root.findAllByType('button')).toHaveLength(0);
    await Renderer.act(async () => app.unmount());
});
