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
jest.mock('../src/components/IdentityResults', () => ({ IdentityResults: 'FlowResults' }));

const TIE_FRONT = 'PERMISO DE RESIDENCIA\nRESI Y TRABAJO\nTEMPORAL RENOVADA\n018197';
const guidedResult = (passport) => ({
    front: { assessment: 'clear', photo: { uri: 'file:///front.jpg' }, cropped: true, documentRead: true },
    ...(passport ? {} : { back: { assessment: 'clear', photo: { uri: 'file:///back.jpg' }, documentRead: true } }),
    selfie: { assessment: 'clear', photo: { uri: 'file:///selfie.jpg' }, faceVerified: true },
    frontText: TIE_FRONT,
    backText: '',
    mrz: null,
    liveness: { passed: true, directions: ['left', 'up', 'right'] },
    tilt: 'done',
    portrait: { uri: 'file:///portrait.jpg', name: 'portrait.jpg', type: 'image/jpeg' },
    signature: { uri: 'file:///signature.jpg', name: 'signature.jpg', type: 'image/jpeg' },
});

test.each([
    ['nie', false, ['capture', 'portrait', 'signature']],
    ['passport', true, []],
])('la captura guiada lleva a los resultados y envía una sola vez (%s)', async (type, passport, accepts) => {
    jest.clearAllMocks();
    smayta.identity.mockResolvedValue({ required: true, state: 'missing', last: null, accepts });
    let renderer;
    const act = ReactTestRenderer.act;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<SmaytaIdentityScreen route={{ params: { country: 'ES' } }} />); });
        await act(async () => { renderer.root.findAllByType('FlowChips')[1].props.onChange(type); });
        await act(async () => { renderer.root.findByProps({ title: 'IdentityCapture.flow.start' }).props.onPress(); });
        const guided = renderer.root.findByType('FlowGuided');
        expect(guided.props.passport).toBe(passport);
        expect(guided.props.documentType).toBe(type);
        await act(async () => { guided.props.onDone(guidedResult(passport)); });
        expect(renderer.root.findAllByType('FlowGuided')).toHaveLength(0);
        const results = renderer.root.findByType('FlowResults');
        expect(results.props.result.liveness.passed).toBe(true);
        let footer;
        await act(async () => { footer = ReactTestRenderer.create(results.props.footer); });
        const send = () => footer.root.findByProps({ title: 'Smayta.identity.send' });
        expect(send().props.disabled).toBe(true);
        expect(smayta.submitIdentity).not.toHaveBeenCalled();
        await act(async () => { footer.root.findByType('FlowCheckbox').props.onCheckedChange(true); });
        await act(async () => { footer.update(renderer.root.findByType('FlowResults').props.footer); });
        await act(async () => { await send().props.onPress(); });
        expect(smayta.submitIdentity).toHaveBeenCalledTimes(1);
        const sent = smayta.submitIdentity.mock.calls[0][0];
        expect(sent).toMatchObject({ document_type: type, front: { uri: 'file:///front.jpg' }, selfie: { uri: 'file:///selfie.jpg' },
            back: passport ? null : { uri: 'file:///back.jpg' } });
        if (accepts.length) {
            // Solo un servidor que lo acepta recibe lo comprobado por la app, el retrato y la firma.
            expect(sent.capture).toEqual({ source: 'app', liveness: 'passed', directions: ['left', 'up', 'right'], tilt: 'done',
                card_access_number: '018197', permit_class: 'RESI Y TRABAJO\nTEMPORAL RENOVADA' });
            expect(sent.portrait.uri).toBe('file:///portrait.jpg');
            expect(sent.signature.uri).toBe('file:///signature.jpg');
        } else {
            expect(sent.capture).toBeUndefined();
            expect(sent.portrait).toBeUndefined();
            expect(sent.signature).toBeUndefined();
        }
        expect(renderer.root.findAllByType('FlowText').map(node => node.props.children)).toContain('IdentityCapture.flow.pending');
    } finally {
        if (renderer) await act(async () => renderer.unmount());
    }
});
