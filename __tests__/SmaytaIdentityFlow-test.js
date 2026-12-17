import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import SmaytaIdentityScreen from '../src/screens/SmaytaIdentityScreen';
import { smayta } from '../src/utils/smayta-api';

jest.mock('@react-navigation/native', () => ({
    useFocusEffect: effect => require('react').useEffect(effect, []),
    useNavigation: () => ({ goBack: jest.fn() }),
}));
jest.mock('@fortawesome/react-native-fontawesome', () => ({ FontAwesomeIcon: 'FlowIcon' }));
jest.mock('@fortawesome/free-solid-svg-icons', () => ({ faCheck: {} }));
jest.mock('tamagui', () => {
    const Checkbox = 'FlowCheckbox';
    const React = require('react');
    const Control = props => React.createElement(Checkbox, props);
    Control.Indicator = 'FlowIndicator';
    return { Checkbox: Control, Text: 'FlowText', XStack: 'FlowRow', YStack: 'FlowColumn' };
});
jest.mock('../src/utils/localize', () => ({ translate: key => key }));
jest.mock('../src/utils/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../src/utils/smayta-api', () => ({
    getSmaytaSessionRevision: () => 1,
    smayta: { submitIdentity: jest.fn(async () => ({})), identity: jest.fn() },
}));
jest.mock('../src/utils/identity-photo-quality', () => ({ assessIdentityPhoto: jest.fn() }));
jest.mock('../src/components/SmaytaUi', () => ({ BigButton: 'FlowButton', Card: 'FlowCard', Chips: 'FlowChips', Field: 'FlowField' }));
jest.mock('../src/components/IdentityCamera', () => ({ IdentityCamera: 'FlowCamera', captureBorder: () => '#16A34A' }));
jest.mock('../src/components/IdentityGuidedCapture', () => ({ IdentityGuidedCapture: 'FlowGuided' }));

const TIE_FRONT = 'PERMISO DE RESIDENCIA\nRESI Y TRABAJO\nTEMPORAL RENOVADA\n018197';
const guidedResult = (detected, { passport = false, frontText = TIE_FRONT } = {}) => ({
    front: { assessment: 'clear', photo: { uri: 'file:///front.jpg' }, cropped: true, documentRead: true },
    ...(passport ? {} : { back: { assessment: 'clear', photo: { uri: 'file:///back.jpg' }, documentRead: true } }),
    selfie: { assessment: 'clear', photo: { uri: 'file:///selfie.jpg' }, faceVerified: true },
    frontText,
    backText: '',
    mrz: null,
    detected,
    portrait: { uri: 'file:///portrait.jpg', name: 'portrait.jpg', type: 'image/jpeg' },
    signature: { uri: 'file:///signature.jpg', name: 'signature.jpg', type: 'image/jpeg' },
});

const act = ReactTestRenderer.act;
async function start(accepts = ['capture', 'portrait', 'signature'], country = 'ES') {
    jest.clearAllMocks();
    smayta.identity.mockResolvedValue({ required: true, state: 'missing', last: null, accepts });
    let renderer;
    await act(async () => { renderer = ReactTestRenderer.create(<SmaytaIdentityScreen route={{ params: { country } }} />); });
    // Sin elegir país ni documento: no hay selectores hasta que haga falta.
    expect(renderer.root.findAllByType('FlowChips')).toHaveLength(0);
    const begin = () => renderer.root.findByProps({ title: 'IdentityCapture.flow.start' });
    expect(begin().props.disabled).toBe(true);
    await act(async () => { renderer.root.findByProps({ testID: 'identity-consent' }).props.onCheckedChange(true); });
    expect(begin().props.disabled).toBe(false);
    await act(async () => { begin().props.onPress(); });
    return renderer;
}
const texts = renderer => renderer.root.findAllByType('FlowText').map(node => node.props.children);

test('documento reconocido (TIE): se envía solo y queda en revisión, sin prueba de vida ni inclinación', async () => {
    const renderer = await start();
    try {
        await act(async () => { renderer.root.findByType('FlowGuided').props.onDone(guidedResult({ country: 'ES', document_type: 'nie' })); });
        expect(smayta.submitIdentity).toHaveBeenCalledTimes(1);
        const sent = smayta.submitIdentity.mock.calls[0][0];
        expect(sent).toMatchObject({ country: 'ES', document_type: 'nie', nin: null, front: { uri: 'file:///front.jpg' }, back: { uri: 'file:///back.jpg' } });
        expect(sent.capture).toEqual({ source: 'app', liveness: 'skipped', directions: [], tilt: 'skipped',
            card_access_number: '018197', permit_class: 'RESI Y TRABAJO\nTEMPORAL RENOVADA' });
        expect(sent.signature.uri).toBe('file:///signature.jpg');
        expect(texts(renderer)).toContain('IdentityCapture.flow.pending');
    } finally {
        await act(async () => renderer.unmount());
    }
});

test('pasaporte: sin reverso; un servidor antiguo no recibe lo comprobado por la app', async () => {
    const renderer = await start([]);
    try {
        await act(async () => { renderer.root.findByType('FlowGuided').props.onDone(guidedResult({ country: 'ES', document_type: 'passport' }, { passport: true, frontText: '' })); });
        const sent = smayta.submitIdentity.mock.calls[0][0];
        expect(sent).toMatchObject({ country: 'ES', document_type: 'passport', back: null });
        expect(sent.capture).toBeUndefined();
        expect(sent.portrait).toBeUndefined();
    } finally {
        await act(async () => renderer.unmount());
    }
});

test('CNI de Argelia: el NIN se lee del anverso; si no se lee, se pide antes de enviar', async () => {
    let renderer = await start(['capture'], 'DZ');
    try {
        await act(async () => { renderer.root.findByType('FlowGuided').props.onDone(guidedResult({ country: 'DZ', document_type: 'cni' }, { frontText: '100000000000000001\n123456789' })); });
        expect(smayta.submitIdentity.mock.calls[0][0]).toMatchObject({ country: 'DZ', document_type: 'cni', nin: '100000000000000001' });
    } finally {
        await act(async () => renderer.unmount());
    }
    renderer = await start(['capture'], 'DZ');
    try {
        await act(async () => { renderer.root.findByType('FlowGuided').props.onDone(guidedResult({ country: 'DZ', document_type: 'cni' }, { frontText: '' })); });
        expect(smayta.submitIdentity).not.toHaveBeenCalled();
        const send = () => renderer.root.findByProps({ title: 'Smayta.identity.send' });
        expect(send().props.disabled).toBe(true);
        await act(async () => { renderer.root.findByType('FlowField').props.onChangeText('100000000000000001'); });
        await act(async () => { await send().props.onPress(); });
        expect(smayta.submitIdentity.mock.calls[0][0]).toMatchObject({ country: 'DZ', document_type: 'cni', nin: '100000000000000001' });
    } finally {
        await act(async () => renderer.unmount());
    }
});

test('documento no reconocido: se pregunta cuál es y se envía al pulsar', async () => {
    const renderer = await start();
    try {
        await act(async () => { renderer.root.findByType('FlowGuided').props.onDone(guidedResult(null)); });
        expect(smayta.submitIdentity).not.toHaveBeenCalled();
        const [countries, documents] = renderer.root.findAllByType('FlowChips');
        expect(countries.props.value).toBe('ES');
        await act(async () => { documents.props.onChange('dni'); });
        await act(async () => { await renderer.root.findByProps({ title: 'Smayta.identity.send' }).props.onPress(); });
        expect(smayta.submitIdentity.mock.calls[0][0]).toMatchObject({ country: 'ES', document_type: 'dni' });
    } finally {
        await act(async () => renderer.unmount());
    }
});
