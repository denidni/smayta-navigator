import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { IdentityCamera, captureBorder } from '../src/components/IdentityCamera';
import { assessIdentityPhoto } from '../src/utils/identity-photo-quality';

jest.mock('react-native-fs', () => ({ unlink: async () => undefined }));
jest.mock('../src/utils', () => ({ resizePhoto: async uri => uri }));
jest.mock('../src/utils/identity-photo-quality', () => ({ assessIdentityPhoto: jest.fn() }));
jest.mock('../src/utils/localize', () => ({ translate: key => key }));
jest.mock('../src/components/SmaytaUi', () => ({ BigButton: 'TestCameraButton' }));
jest.mock('tamagui', () => ({ Text: 'TestCameraText', XStack: 'TestCameraRow', YStack: 'TestCameraColumn' }));
jest.mock('react-native-vision-camera', () => {
    const React = require('react');
    const Camera = React.forwardRef(({ onInitialized }, ref) => {
        React.useImperativeHandle(ref, () => ({ takePhoto: async () => ({ path: '/test-selfie.jpg' }) }));
        React.useEffect(() => { onInitialized(); }, []);
        return null;
    });
    Camera.getCameraPermissionStatus = () => 'granted';
    return { Camera, useCameraDevice: () => ({ id: 'test-camera' }) };
});

test('guía ambos giros antes de la selfie y muestra el resultado de calidad', async () => {
    assessIdentityPhoto.mockResolvedValue('clear');
    const onUse = jest.fn();
    let renderer;
    const act = ReactTestRenderer.act;
    await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='selfie' passport={false} onClose={jest.fn()} onUse={onUse} />); });
    const guide = () => renderer.root.findByType('TestCameraText').props.children;
    const press = async title => {
        const button = renderer.root.findByProps({ title });
        expect(button.props.disabled).not.toBe(true);
        await act(async () => { button.props.onPress(); });
    };
    expect(guide()).toBe('IdentityCapture.pose.right');
    await press('IdentityCapture.pose.next');
    expect(guide()).toBe('IdentityCapture.pose.left');
    await press('IdentityCapture.pose.next');
    expect(guide()).toBe('IdentityCapture.pose.center');
    await press('Smayta.photo.camera');
    expect(guide()).toBe('IdentityCapture.clear');
    await press('CameraCapture.done');
    expect(onUse).toHaveBeenCalledWith({ assessment: 'clear', photo: { uri: 'file:///test-selfie.jpg', name: 'selfie.jpg', type: 'image/jpeg' } });
    await act(async () => renderer.unmount());
});

test('reserva el verde para una foto evaluada con buena calidad', () => {
    expect(captureBorder('clear')).toBe('#16A34A');
    for (const result of [undefined, 'unchecked', 'dark', 'light', 'detail']) expect(captureBorder(result)).toBe('#DC2626');
});
