import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Image, Linking, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { Camera } from 'react-native-vision-camera';
import { IdentityCamera, captureBorder } from '../src/components/IdentityCamera';
import { assessIdentityPhoto } from '../src/utils/identity-photo-quality';
import { resizePhoto } from '../src/utils';

jest.mock('react-native-fs', () => ({ unlink: async () => undefined }));
jest.mock('../src/utils', () => ({ resizePhoto: jest.fn(async uri => uri) }));
jest.mock('../src/utils/identity-photo-quality', () => ({ assessIdentityPhoto: jest.fn() }));
jest.mock('../src/utils/localize', () => ({ translate: key => key }));
jest.mock('../src/components/SmaytaUi', () => ({ BigButton: 'TestCameraButton' }));
jest.mock('tamagui', () => ({ Text: 'TestCameraText', XStack: 'TestCameraRow', YStack: 'TestCameraColumn' }));
jest.mock('react-native-svg', () => ({
    __esModule: true, default: 'TestFaceFrame', ClipPath: 'TestFaceClip', Defs: 'TestFaceDefs', Image: 'TestFacePhoto', Path: 'TestFacePath',
}));
jest.mock('react-native-vision-camera', () => {
    const React = require('react');
    const Camera = React.forwardRef(({ onInitialized, onPreviewStarted }, ref) => {
        React.useImperativeHandle(ref, () => ({
            takePhoto: async () => ({ path: '/test-selfie.jpg' }),
            takeSnapshot: async () => ({ path: '/test-preview.jpg' }),
        }));
        React.useEffect(() => { onInitialized(); onPreviewStarted(); }, []);
        return null;
    });
    Camera.getCameraPermissionStatus = () => 'granted';
    return { Camera, useCameraDevice: () => ({ id: 'test-camera' }) };
});

test('la vista previa anuncia que el documento es legible antes de tocar el disparador', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const onUse = jest.fn();
    const readSnapshot = jest.fn()
        .mockResolvedValueOnce('DOCUMENTO NACIONAL DE IDENTIDAD\n99999999R')
        .mockResolvedValue('No document');
    NativeModules.SmaytaIdentityOcr = { readSnapshot };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='front' passport={false} onClose={jest.fn()} onUse={onUse} />); });
        const hint = () => renderer.root.findByType('TestCameraText').props.children;
        expect(hint()).toBe('IdentityCapture.documentGuide');
        await act(async () => { await jest.advanceTimersByTimeAsync(250); });
        expect(readSnapshot).toHaveBeenCalledWith('/test-preview.jpg');
        expect(hint()).toBe('IdentityCapture.readable');
        expect(onUse).not.toHaveBeenCalled();
        await act(async () => { await jest.advanceTimersByTimeAsync(700); });
        expect(hint()).toBe('IdentityCapture.documentGuide');
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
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
    for (const pose of ['up', 'down', 'right', 'left']) {
        expect(guide()).toBe(`IdentityCapture.pose.${pose}`);
        await press('IdentityCapture.pose.next');
    }
    expect(guide()).toBe('IdentityCapture.pose.center');
    await press('Smayta.photo.camera');
    expect(guide()).toBe('IdentityCapture.pose.reviewOnly');
    const frame = renderer.root.findByType('TestFaceFrame');
    expect(frame.props.height).toBeGreaterThan(frame.props.width * 1.3);
    expect(frame.findByType('TestFacePhoto').props.clipPath).toBe('url(#identityFace)');
    expect(frame.findAllByType('TestFacePath').some(path => path.props.stroke === '#DC2626')).toBe(true);
    await press('CameraCapture.done');
    expect(onUse).toHaveBeenCalledWith({ assessment: 'clear', photo: { uri: 'file:///test-selfie.jpg', name: 'selfie.jpg', type: 'image/jpeg' } });
    await act(async () => renderer.unmount());
});

test('reserva el verde para una foto evaluada con buena calidad', () => {
    expect(captureBorder('clear')).toBe('#16A34A');
    for (const result of [undefined, 'unchecked', 'dark', 'light', 'detail']) expect(captureBorder(result)).toBe('#DC2626');
});

test.each([
    ['clear', true],
    ['detail', false],
])('la captura guiada avanza automáticamente solo con una foto clara (%s)', async (assessment, autoAdvance) => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const onUse = jest.fn();
    NativeModules.SmaytaIdentityOcr = { readSnapshot: async () => 'DOCUMENTO NACIONAL DE IDENTIDAD\n99999999R' };
    assessIdentityPhoto.mockResolvedValueOnce(assessment);
    let renderer;
    const act = ReactTestRenderer.act;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='front' passport={false}
            step={{ number: 1, total: 3, title: 'Anverso' }} onClose={jest.fn()} onUse={onUse} />); });
        expect(renderer.root.findAllByType('TestCameraButton')).toHaveLength(0);
        await act(async () => { await jest.advanceTimersByTimeAsync(250); });
        expect(onUse).not.toHaveBeenCalled();
        await act(async () => { await jest.advanceTimersByTimeAsync(450); });
        expect(renderer.root.findByType(Image).props.source.uri).toBe('file:///test-selfie.jpg');
        expect(onUse).not.toHaveBeenCalled();
        if (autoAdvance) expect(renderer.root.findAllByType('TestCameraButton')).toHaveLength(0);
        await act(async () => { await jest.advanceTimersByTimeAsync(850); });
        if (!autoAdvance) {
            expect(onUse).not.toHaveBeenCalled();
            await act(async () => { renderer.root.findByProps({ title: 'IdentityCapture.flow.usePhoto' }).props.onPress(); });
        }
        expect(onUse).toHaveBeenCalledTimes(1);
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('en Android detecta las cuatro posiciones y habilita la selfie al mirar de frente', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    let angles = { yaw: -24, pitch: 0, centered: true };
    NativeModules.SmaytaIdentityOcr = { readFacePose: async () => angles };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='selfie' passport={false} onClose={jest.fn()} onUse={jest.fn()} />); });
        const hint = () => renderer.root.findByType('TestCameraText').props.children;
        const advance = async () => {
            await act(async () => { await jest.advanceTimersByTimeAsync(900); });
        };
        expect(renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.disabled).toBe(true);
        await advance();
        expect(hint()).toBe('IdentityCapture.pose.align');
        angles = { yaw: 2, pitch: 3, centered: true };
        await advance();
        for (const [pose, yaw, pitch] of [['up', 0, 18], ['down', 0, -18], ['right', 15, 25], ['left', -17, 24]]) {
            expect(hint()).toBe(`IdentityCapture.pose.${pose}`);
            if (pose === 'right') {
                angles = { yaw: -15, pitch, centered: false };
                await advance();
                expect(hint()).toBe('IdentityCapture.pose.right');
            }
            angles = { yaw, pitch, centered: pose === 'up' || pose === 'down' };
            await advance();
        }
        expect(hint()).toBe('IdentityCapture.pose.center');
        angles = { yaw: 4, pitch: 3, centered: false };
        await advance();
        expect(renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.disabled).toBe(true);
        angles = { yaw: 4, pitch: 3, centered: true };
        await advance();
        expect(hint()).toBe('IdentityCapture.pose.ready');
        expect(renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.disabled).toBe(false);
        expect(renderer.root.findAllByType('TestFacePath').some(path => path.props.stroke === '#16A34A')).toBe(true);
        angles = null;
        await advance();
        expect(renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.disabled).toBe(true);
        expect(hint()).toBe('IdentityCapture.pose.align');
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test.each(['selfie', 'front'])('el marco de %s muestra la cámara sobre blanco y el mensaje justo debajo', async side => {
    let renderer;
    const act = ReactTestRenderer.act;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side={side} passport={false} onClose={jest.fn()} onUse={jest.fn()} />); });
        const layout = renderer.root.findAll(node => typeof node.props.onLayout === 'function')[0];
        await act(async () => { layout.props.onLayout({ nativeEvent: { layout: { width: 360, height: 600 } } }); });
        const mask = renderer.root.findAllByType('TestFacePath').find(node => node.props.fillRule === 'evenodd');
        expect(mask.props.fill).toBe('#FFFFFF');
        expect(mask.props.d).toMatch(/^M0 0 H360 V600 H0 Z M/);
        const frameWidth = 360 * (side === 'selfie' ? 0.74 : 0.88);
        const frameHeight = frameWidth / (side === 'selfie' ? 0.72 : 1.59);
        const guide = renderer.root.findByType('TestCameraText');
        expect(guide.parent.props.style[1].top).toBeCloseTo(300 + frameHeight / 2 + 12);
    } finally {
        if (renderer) await act(async () => renderer.unmount());
    }
});

test('si la selfie no detecta un rostro, muestra ayuda y no permite tomar una foto del techo', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    NativeModules.SmaytaIdentityOcr = { readFacePose: async () => null };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='selfie' passport={false}
            step={{ number: 3, total: 3, title: 'Selfie' }} onClose={jest.fn()} onUse={jest.fn()} />); });
        expect(renderer.root.findAllByType('TestCameraButton')).toHaveLength(0);
        await act(async () => { await jest.advanceTimersByTimeAsync(12000); });
        expect(renderer.root.findAllByType('TestCameraText').map(node => node.props.children)).toContain('IdentityCapture.pose.findFace');
        expect(renderer.root.findAllByProps({ title: 'Smayta.photo.camera' })).toHaveLength(0);
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('descarta el disparo si el rostro sale del encuadre después de completar los movimientos', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    let angles = { yaw: 0, pitch: 0, centered: true };
    const photoHasFace = jest.fn().mockResolvedValue(false);
    const onUse = jest.fn();
    NativeModules.SmaytaIdentityOcr = { readFacePose: async () => angles, photoHasFace };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='selfie' passport={false} onClose={jest.fn()} onUse={onUse} />); });
        for (const [yaw, pitch] of [[0, 0], [0, 18], [0, -18], [24, 0], [-24, 0], [0, 0]]) {
            angles = { yaw, pitch, centered: true };
            await act(async () => { await jest.advanceTimersByTimeAsync(900); });
        }
        await act(async () => { renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.onPress(); });
        expect(photoHasFace).toHaveBeenCalledWith('/test-selfie.jpg');
        expect(renderer.root.findAllByType('TestFacePhoto')).toHaveLength(0);
        expect(renderer.root.findByType('TestCameraText').props.children).toBe('IdentityCapture.pose.noFacePhoto');
        expect(onUse).not.toHaveBeenCalled();
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('completa el giro lateral y toma y guarda automáticamente la selfie al volver de frente', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    let angles = { yaw: 0, pitch: 0, centered: true };
    const photoHasFace = jest.fn().mockResolvedValue(true);
    const onUse = jest.fn();
    NativeModules.SmaytaIdentityOcr = { readFacePose: async () => angles, photoHasFace };
    assessIdentityPhoto.mockResolvedValueOnce('clear');
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='selfie' passport={false}
            step={{ number: 3, total: 3, title: 'Selfie' }} onClose={jest.fn()} onUse={onUse} />); });
        for (const [yaw, pitch, centered] of [[0, 0, true], [0, 16, true], [0, -16, true], [14, 23, false], [-15, 23, false]]) {
            angles = { yaw, pitch, centered };
            await act(async () => { await jest.advanceTimersByTimeAsync(900); });
        }
        expect(photoHasFace).not.toHaveBeenCalled();
        angles = { yaw: 2, pitch: 2, centered: true };
        await act(async () => { await jest.advanceTimersByTimeAsync(550); });
        expect(renderer.root.findAllByType('TestFacePath').some(path => path.props.stroke === '#16A34A')).toBe(true);
        expect(photoHasFace).not.toHaveBeenCalled();
        await act(async () => { await jest.advanceTimersByTimeAsync(450); });
        expect(photoHasFace).toHaveBeenCalledWith('/test-selfie.jpg');
        await act(async () => { await jest.advanceTimersByTimeAsync(850); });
        expect(onUse).toHaveBeenCalledTimes(1);
        expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ faceVerified: true }));
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('si falla la reducción de una foto capturada, conserva la original sin pedir permiso otra vez', async () => {
    resizePhoto.mockRejectedValueOnce(new Error('Cannot resize'));
    assessIdentityPhoto.mockResolvedValueOnce('unchecked');
    let renderer;
    const act = ReactTestRenderer.act;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='front' passport={false} onClose={jest.fn()} onUse={jest.fn()} />); });
        await act(async () => { renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.onPress(); });
        expect(assessIdentityPhoto).toHaveBeenLastCalledWith('file:///test-selfie.jpg');
        expect(renderer.root.findByProps({ title: 'CameraCapture.done' })).toBeDefined();
        expect(renderer.root.findAllByProps({ title: 'IdentityCapture.permission.allow' })).toHaveLength(0);
    } finally {
        if (renderer) await act(async () => renderer.unmount());
    }
});

test.each([
    ['DOCUMENTO NACIONAL DE IDENTIDAD\n99999999R', true, 'file:///test-crop.jpg'],
    ['Borde recortado sin número', false, 'file:///test-selfie.jpg'],
])('usa el recorte solo cuando sigue siendo legible (%s)', async (text, cropped, uri) => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const cropDocument = jest.fn().mockResolvedValue({ path: '/test-crop.jpg', text });
    NativeModules.SmaytaIdentityOcr = { cropDocument, readSnapshot: async () => '' };
    assessIdentityPhoto.mockResolvedValueOnce('clear');
    const onUse = jest.fn();
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side='front' passport={false} onClose={jest.fn()} onUse={onUse} />); });
        await act(async () => { renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.onPress(); });
        expect(cropDocument).toHaveBeenCalledWith('/test-selfie.jpg', false);
        expect(renderer.root.findByType(Image).props.source.uri).toBe(uri);
        await act(async () => { renderer.root.findByProps({ title: 'CameraCapture.done' }).props.onPress(); });
        expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ cropped, photo: expect.objectContaining({ uri }) }));
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
    }
});

test.each([
    ['back', false, 'I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<'],
    ['front', true, 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10'],
])('solo conserva el recorte de %s con MRZ válida (pasaporte: %s)', async (side, passport, text) => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const cropDocument = jest.fn().mockResolvedValue({ path: '/test-crop.jpg', text });
    NativeModules.SmaytaIdentityOcr = { cropDocument, readSnapshot: async () => '' };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityCamera side={side} passport={passport} onClose={jest.fn()} onUse={jest.fn()} />); });
        await act(async () => { renderer.root.findByProps({ title: 'Smayta.photo.camera' }).props.onPress(); });
        expect(cropDocument).toHaveBeenCalledWith('/test-selfie.jpg', passport);
        expect(renderer.root.findByType(Image).props.source.uri).toBe('file:///test-crop.jpg');
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
    }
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
