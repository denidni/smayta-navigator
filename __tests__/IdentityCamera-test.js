import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { Camera } from 'react-native-vision-camera';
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

test('si Android ya denegó la cámara, ofrece volver a pedir permiso y abrir Ajustes', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const status = jest.spyOn(Camera, 'getCameraPermissionStatus').mockReturnValue('denied');
    const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValueOnce('never_ask_again').mockResolvedValueOnce('granted');
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='front' passport={false} onClose={jest.fn()} onUse={jest.fn()} />); });
        const press = async title => {
            await act(async () => { renderer.root.findByProps({ title }).props.onPress(); });
        };
        await press('IdentityCapture.permission.allow');
        expect(request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.CAMERA);
        await press('IdentityCapture.permission.settings');
        expect(settings).toHaveBeenCalledTimes(1);
        await press('IdentityCapture.permission.allow');
        expect(renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.disabled).toBe(false);
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        os.restore();
        status.mockRestore();
        request.mockRestore();
        settings.mockRestore();
    }
});
