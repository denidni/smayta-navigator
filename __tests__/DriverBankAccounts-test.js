jest.mock('../src/utils/pick-pdf', () => ({ pickPdf: jest.fn(), removePickedPdf: jest.fn() }));
import React from 'react';
import Renderer from 'react-test-renderer';
const mockList = jest.fn();
const mockAdd = jest.fn();
const mockCode = jest.fn();
const mockProof = jest.fn();
const mockPhoto = jest.fn();
jest.mock('@react-navigation/native', () => ({ useFocusEffect: callback => require('react').useEffect(callback, [callback]) }));
jest.mock('../src/utils/localize', () => ({ translate: key => key }));
jest.mock('../src/utils/smayta-api', () => ({
    getSmaytaSessionRevision: () => 1,
    smayta: { driverBankAccounts: mockList, addDriverBankAccount: mockAdd, driverBankCode: mockCode, uploadDriverBankProof: mockProof },
}));
jest.mock('tamagui', () => ({ Text: 'text', YStack: 'stack' }));
jest.mock('../src/components/SmaytaUi', () => ({
    BigButton: 'button', Card: 'card', Field: 'field', pickPhoto: mockPhoto,
}));
beforeEach(() => jest.resetAllMocks());
const Screen = require('../src/screens/SmaytaBankAccountsScreen').default;
const account = { id: 'test-bank', numero: 'ES00001111222233334444', estado: 'codigo', banco_nombre: 'Ficticio', moneda: 'eur' };
const list = (cuentas, pais = 'es') => ({ pais, titular: 'Ensayo', espera_horas: 48, cuentas });

test('añade, confirma por código y sube una foto sin abrir la web', async () => {
    const photo = { uri: 'file:///local/test-proof.jpg', name: 'prueba.jpg', type: 'image/jpeg' };
    mockList.mockResolvedValueOnce(list([])).mockResolvedValueOnce(list([account]))
        .mockResolvedValueOnce(list([{ ...account, estado: 'justificante' }]))
        .mockResolvedValueOnce(list([{ ...account, estado: 'revision' }]));
    mockPhoto.mockResolvedValueOnce(photo);
    let app;
    await Renderer.act(async () => { app = Renderer.create(<Screen />); });
    const button = title => app.root.findAllByType('button').find(node => node.props.title === title);
    const field = label => app.root.findAllByType('field').find(node => node.props.label === label);
    expect(button('BankAccounts.add').props.disabled).toBe(true);
    await Renderer.act(async () => field('BankAccounts.iban').props.onChangeText(account.numero));
    await Renderer.act(async () => button('BankAccounts.add').props.onPress());
    expect(mockAdd).toHaveBeenCalledWith(account.numero, '');
    const serialized = app.root.findAllByType('text').map(node => node.props.children).join(' ');
    expect(serialized).toContain('•••• 4444');
    expect(serialized).not.toContain(account.numero);
    await Renderer.act(async () => field('BankAccounts.code').props.onChangeText('١٢٣٤٥٦'));
    await Renderer.act(async () => button('BankAccounts.confirm').props.onPress());
    expect(mockCode).toHaveBeenCalledWith(account.id, '123456');
    await Renderer.act(async () => button('BankAccounts.upload').props.onPress());
    expect(mockProof).toHaveBeenCalledWith(account.id, photo);
    expect(app.root.findAllByType('text').map(node => node.props.children)).toContain('BankAccounts.revision');
    await Renderer.act(async () => app.unmount());
});

test('en Argelia presenta RIB en lugar de IBAN', async () => {
    mockList.mockResolvedValueOnce(list([], 'dz'));
    let app;
    await Renderer.act(async () => { app = Renderer.create(<Screen />); });
    expect(app.root.findAllByType('field').map(node => node.props.label)).toEqual(['BankAccounts.rib', 'BankAccounts.alias']);
    await Renderer.act(async () => app.unmount());
});
