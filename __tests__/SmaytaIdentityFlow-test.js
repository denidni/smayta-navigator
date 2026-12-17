import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import SmaytaIdentityScreen from '../src/screens/SmaytaIdentityScreen';
import { smayta } from '../src/utils/smayta-api';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn(), useNavigation: () => ({ goBack: jest.fn() }) }));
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
jest.mock('../src/utils/smayta-api', () => ({ smayta: { submitIdentity: jest.fn(async () => ({})) } }));
jest.mock('../src/utils/identity-photo-quality', () => ({ assessIdentityPhoto: jest.fn() }));
jest.mock('../src/components/SmaytaUi', () => ({ BigButton: 'FlowButton', Card: 'FlowCard', Chips: 'FlowChips', Field: 'FlowField' }));
jest.mock('../src/components/IdentityCamera', () => ({ IdentityCamera: 'FlowCamera', captureBorder: () => '#16A34A' }));

test.each([
    ['dni', ['front', 'back', 'selfie']],
    ['passport', ['front', 'selfie']],
])('mantiene un recorrido de captura y un único envío para %s', async (type, sides) => {
    jest.clearAllMocks();
    let renderer;
    const act = ReactTestRenderer.act;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<SmaytaIdentityScreen route={{ params: { country: 'ES' } }} />); });
        const findButton = title => renderer.root.findByProps({ title });
        await act(async () => { renderer.root.findAllByType('FlowChips')[1].props.onChange(type); });
        await act(async () => { findButton('IdentityCapture.flow.start').props.onPress(); });
        for (const [index, side] of sides.entries()) {
            const camera = renderer.root.findByType('FlowCamera');
            expect(camera.props.side).toBe(side);
            expect(camera.props.step).toMatchObject({ number: index + 1, total: sides.length });
            await act(async () => { camera.props.onUse({ assessment: 'clear', photo: { uri: `file:///${side}.jpg` } }); });
        }
        expect(renderer.root.findAllByType('FlowCamera')).toHaveLength(0);
        expect(smayta.submitIdentity).not.toHaveBeenCalled();
        expect(findButton('Smayta.identity.send').props.disabled).toBe(true);
        await act(async () => { renderer.root.findByType('FlowCheckbox').props.onCheckedChange(true); });
        await act(async () => { await findButton('Smayta.identity.send').props.onPress(); });
        expect(smayta.submitIdentity).toHaveBeenCalledTimes(1);
        expect(smayta.submitIdentity).toHaveBeenCalledWith(expect.objectContaining({ document_type: type,
            front: { uri: 'file:///front.jpg' }, back: type === 'passport' ? null : { uri: 'file:///back.jpg' }, selfie: { uri: 'file:///selfie.jpg' } }));
        expect(renderer.root.findAllByType('FlowText').map(node => node.props.children)).toContain('IdentityCapture.flow.pending');
    } finally {
        if (renderer) await act(async () => renderer.unmount());
    }
});
