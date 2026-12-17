import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { NativeModules, Platform } from 'react-native';
import { IdentityGuidedCapture } from '../src/components/IdentityGuidedCapture';
import { assessIdentityPhoto } from '../src/utils/identity-photo-quality';

jest.mock('react-native-fs', () => ({ unlink: async () => undefined }));
jest.mock('../src/utils', () => ({ resizePhoto: jest.fn(async uri => uri) }));
jest.mock('../src/utils/identity-photo-quality', () => ({ assessIdentityPhoto: jest.fn(async () => 'clear') }));
jest.mock('../src/utils/localize', () => ({ translate: key => key }));
jest.mock('react-native-svg', () => {
    const React = require('react');
    const make = name => props => React.createElement(name, props, props.children);
    return { __esModule: true, default: make('GuidedSvg'), Circle: make('GuidedCircle'), G: make('GuidedGroup'), Path: make('GuidedPath'), Rect: make('GuidedRect') };
});
jest.mock('react-native-vision-camera', () => {
    const React = require('react');
    let photo = 0;
    const Camera = React.forwardRef(({ onPreviewStarted }, ref) => {
        React.useImperativeHandle(ref, () => ({
            takePhoto: async () => ({ path: `/photo-${++photo}.jpg` }),
            takeSnapshot: async () => ({ path: '/preview.jpg' }),
        }));
        React.useEffect(() => { onPreviewStarted?.(); }, []);
        return null;
    });
    Camera.getCameraPermissionStatus = () => 'granted';
    Camera.requestCameraPermission = async () => 'granted';
    return { Camera, useCameraDevice: position => ({ id: position }) };
});

const TD1 = 'I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<';
const FRONT = 'DOCUMENTO NACIONAL DE IDENTIDAD\n99999999R';

const pill = renderer => renderer.root.findAll(node => node.props.testID === 'identity-pill' && typeof node.props.children === 'string')
    .map(node => node.props.children)[0];
const has = (renderer, id) => renderer.root.findAll(node => node.props.testID === id).length > 0;
// Solo la X de cerrar (y «Empezar» en la preparación de la selfie) se pueden pulsar.
const buttons = renderer => [...new Set(renderer.root.findAll(node => typeof node.type !== 'string' && node.props.accessibilityRole === 'button' && node.props.testID).map(node => node.props.testID))];

test('documento, inclinación, reverso y selfie con prueba de vida, sin botones durante la captura', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    let screen = 'front';
    let tilt = 0;
    let pose = null;
    NativeModules.SmaytaIdentityOcr = {
        readSnapshot: jest.fn(async () => (screen === 'front' ? FRONT : screen === 'back' ? TD1 : '')),
        cropDocument: jest.fn(async () => null),
        documentTilt: jest.fn(async () => tilt),
        readFacePose: jest.fn(async () => pose),
        photoHasFace: jest.fn(async () => true),
        cropPortrait: jest.fn(async () => '/portrait.jpg'),
        cropRegion: jest.fn(async () => '/signature.jpg'),
    };
    const onDone = jest.fn();
    const act = ReactTestRenderer.act;
    const wait = async ms => { for (let t = 0; t < ms; t += 250) await act(async () => { await jest.advanceTimersByTimeAsync(Math.min(250, ms - t)); }); };
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture passport={false} documentType='dni' onClose={jest.fn()} onDone={onDone} />); });
        expect(has(renderer, 'identity-document-front')).toBe(true);
        expect(buttons(renderer)).toEqual(['identity-close']);
        screen = 'none';
        await wait(300);
        expect(pill(renderer)).toBe('IdentityFlow.doc.fit');
        screen = 'front';
        await wait(700);
        expect(pill(renderer)).toBe('IdentityFlow.doc.processing');
        await wait(1500);

        // Inclinación: primero la ilustración, luego las casillas de cada lado.
        expect(has(renderer, 'identity-tilt')).toBe(true);
        expect(has(renderer, 'identity-tilt-illustration')).toBe(true);
        expect(pill(renderer)).toBe('IdentityFlow.doc.tilt');
        expect(buttons(renderer)).toEqual(['identity-close']);
        await wait(1800);
        tilt = 0.09;
        await wait(700);
        tilt = -0.1;
        await wait(700);
        await wait(500);

        expect(has(renderer, 'identity-document-back')).toBe(true);
        expect(pill(renderer)).toBe('IdentityFlow.doc.flip');
        screen = 'back';
        await wait(2500);
        await wait(1000);
        await wait(1500);

        expect(has(renderer, 'identity-selfie-intro')).toBe(true);
        expect(buttons(renderer).sort()).toEqual(['identity-close', 'identity-selfie-start']);
        await act(async () => { renderer.root.findByProps({ testID: 'identity-selfie-start' }).props.onPress(); });
        expect(pill(renderer)).toBe('IdentityFlow.selfie.preparing');
        await wait(1300);

        pose = { yaw: 0, pitch: 0, centered: true, size: 0.18, noseX: 0, noseY: 0.5 };
        await wait(700);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.closer');
        pose = { yaw: 0, pitch: 0, centered: true, size: 0.88, noseX: 0, noseY: 0.5 };
        await wait(400);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.farther');
        pose = { yaw: 1, pitch: 1, centered: true, size: 0.45, noseX: 0, noseY: 0.5 };
        await wait(1000);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.still');
        await wait(2400);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.turn');
        expect(buttons(renderer)).toEqual(['identity-close']);

        const moves = {
            up: { yaw: 1, pitch: 11, noseX: 0, noseY: 0.4 },
            down: { yaw: 1, pitch: -11, noseX: 0, noseY: 0.6 },
            right: { yaw: 16, pitch: 1, noseX: 0.2, noseY: 0.5 },
            left: { yaw: -16, pitch: 1, noseX: -0.2, noseY: 0.5 },
        };
        const asked = [];
        for (let i = 0; i < 3; i++) {
            const direction = ['up', 'down', 'right', 'left'].find(d => has(renderer, `identity-turn-${d}`));
            asked.push(direction);
            pose = { ...moves[direction], centered: false, size: 0.45 };
            await wait(1000);
        }
        expect(new Set(asked).size).toBe(3);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.center');
        pose = { yaw: 1, pitch: 1, centered: true, size: 0.45, noseX: 0, noseY: 0.5 };
        await wait(1000);
        expect(NativeModules.SmaytaIdentityOcr.photoHasFace).toHaveBeenCalled();
        await wait(1200);

        expect(onDone).toHaveBeenCalledTimes(1);
        const result = onDone.mock.calls[0][0];
        expect(result.liveness).toEqual({ passed: true, directions: asked });
        expect(result.tilt).toBe('done');
        expect(result.mrz).toMatchObject({ surname: 'ERIKSSON', valid: true });
        expect(result.front).toMatchObject({ documentRead: true, assessment: 'clear' });
        expect(result.back).toMatchObject({ documentRead: true });
        expect(result.selfie).toMatchObject({ faceVerified: true });
        expect(result.portrait.uri).toBe('file:///portrait.jpg');
        // La firma solo se recorta en el TIE (su sitio es fijo).
        expect(result.signature).toBeUndefined();
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('una selfie sin cara no se acepta: vuelve a pedir mirar al círculo', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    assessIdentityPhoto.mockResolvedValue('clear');
    let pose = null;
    NativeModules.SmaytaIdentityOcr = {
        readSnapshot: async () => 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10',
        readFacePose: jest.fn(async () => pose),
        photoHasFace: jest.fn(async () => false),
    };
    const onDone = jest.fn();
    const act = ReactTestRenderer.act;
    const wait = async ms => { for (let t = 0; t < ms; t += 250) await act(async () => { await jest.advanceTimersByTimeAsync(Math.min(250, ms - t)); }); };
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture passport documentType='passport' onClose={jest.fn()} onDone={onDone} />); });
        await wait(3000);
        // Sin el detector de inclinación no se queda parado.
        await wait(3000);
        await act(async () => { renderer.root.findByProps({ testID: 'identity-selfie-start' }).props.onPress(); });
        await wait(1300);
        pose = { yaw: 0, pitch: 0, centered: true, size: 0.45, noseX: 0, noseY: 0.5 };
        await wait(4500);
        const moves = { up: { pitch: 11, noseY: 0.4, yaw: 0, noseX: 0 }, down: { pitch: -11, noseY: 0.6, yaw: 0, noseX: 0 },
            right: { yaw: 16, noseX: 0.2, pitch: 0, noseY: 0.5 }, left: { yaw: -16, noseX: -0.2, pitch: 0, noseY: 0.5 } };
        for (let i = 0; i < 3; i++) {
            const direction = ['up', 'down', 'right', 'left'].find(d => has(renderer, `identity-turn-${d}`));
            pose = { ...moves[direction], centered: false, size: 0.45 };
            await wait(1000);
        }
        pose = { yaw: 0, pitch: 0, centered: true, size: 0.45, noseX: 0, noseY: 0.5 };
        await wait(1000);
        expect(NativeModules.SmaytaIdentityOcr.photoHasFace).toHaveBeenCalled();
        expect(pill(renderer)).toBe('IdentityFlow.selfie.noFacePhoto');
        expect(has(renderer, 'identity-selfie-done')).toBe(false);
        expect(onDone).not.toHaveBeenCalled();
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('lee solo la zona del marco, que va arriba y no en el centro de la pantalla', () => {
    const { frameRegion } = require('../src/components/IdentityGuidedCapture');
    // Pantalla de 400 × 1000 y marco de 360 × 226 a 160 del borde de arriba (como en un móvil alto).
    const region = frameRegion({ x: 20, y: 160, width: 360, height: 226 }, 400, 1000);
    expect(region.left).toBeCloseTo(0.014, 3);
    expect(region.top).toBeCloseTo(0.142, 3);
    expect(region.top + region.height).toBeCloseTo(0.404, 3);
    expect(region.left + region.width).toBeCloseTo(0.986, 3);
    // La zona del centro (de 0,35 a 0,65), la que se leía antes, apenas toca el marco.
    expect(region.top + region.height).toBeLessThan(0.5);
});

test('con readSnapshotRegion, el documento se lee en la zona del marco', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const readSnapshotRegion = jest.fn(async () => FRONT);
    NativeModules.SmaytaIdentityOcr = {
        readSnapshot: jest.fn(async () => ''),
        readSnapshotRegion,
        cropDocument: jest.fn(async () => null),
        documentTilt: jest.fn(async () => null),
    };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture passport={false} onClose={() => undefined} onDone={() => undefined} />); });
        await act(async () => { await jest.advanceTimersByTimeAsync(1500); });
        expect(readSnapshotRegion).toHaveBeenCalled();
        const [, left, top, width, height] = readSnapshotRegion.mock.calls[0];
        expect(left).toBeGreaterThanOrEqual(0);
        expect(top).toBeGreaterThan(0);
        expect(top + height).toBeLessThanOrEqual(1);
        expect(left + width).toBeLessThanOrEqual(1);
        expect(NativeModules.SmaytaIdentityOcr.readSnapshot).not.toHaveBeenCalled();
    } finally {
        await act(async () => { renderer?.unmount(); });
        os.restore();
        jest.useRealTimers();
    }
});

test('la foto final se hace aunque la cabeza no vuelva justo a la postura del principio (móvil bajo)', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    assessIdentityPhoto.mockResolvedValue('clear');
    let pose = null;
    NativeModules.SmaytaIdentityOcr = {
        readSnapshot: async () => 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10',
        readFacePose: jest.fn(async () => pose),
        photoHasFace: jest.fn(async () => true),
    };
    const onDone = jest.fn();
    const act = ReactTestRenderer.act;
    const wait = async ms => { for (let t = 0; t < ms; t += 250) await act(async () => { await jest.advanceTimersByTimeAsync(Math.min(250, ms - t)); }); };
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture passport documentType='passport' onClose={jest.fn()} onDone={onDone} />); });
        await wait(6000);
        await act(async () => { renderer.root.findByProps({ testID: 'identity-selfie-start' }).props.onPress(); });
        await wait(1300);
        // De frente con el móvil algo bajo: unos 22° de inclinación, que antes no se aceptaban.
        pose = { yaw: 0, pitch: 22, centered: true, size: 0.45, noseX: 0, noseY: 0.5 };
        await wait(4500);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.turn');
        const moves = { up: { pitch: 33, noseY: 0.4, yaw: 0, noseX: 0 }, down: { pitch: 11, noseY: 0.6, yaw: 0, noseX: 0 },
            right: { yaw: 16, noseX: 0.2, pitch: 22, noseY: 0.5 }, left: { yaw: -16, noseX: -0.2, pitch: 22, noseY: 0.5 } };
        for (let i = 0; i < 3; i++) {
            const direction = ['up', 'down', 'right', 'left'].find(d => has(renderer, `identity-turn-${d}`));
            pose = { ...moves[direction], centered: false, size: 0.45 };
            await wait(1000);
        }
        // Vuelve de frente, pero 18° más inclinada que al empezar: no cuenta como la misma postura...
        pose = { yaw: 2, pitch: 4, centered: true, size: 0.45, noseX: 0, noseY: 0.5 };
        await wait(2000);
        expect(NativeModules.SmaytaIdentityOcr.photoHasFace).not.toHaveBeenCalled();
        // ...y a los 6 s se acepta igualmente una cara de frente dentro del círculo.
        await wait(6000);
        expect(NativeModules.SmaytaIdentityOcr.photoHasFace).toHaveBeenCalled();
        expect(onDone).toHaveBeenCalledTimes(1);
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('la zona del marco se pasa a la foto, que es más ancha que la pantalla', () => {
    const { photoRegion } = require('../src/components/IdentityGuidedCapture');
    // Pantalla 0,4 (ancho/alto) y foto 3:4 tomada en apaisado (4000 × 3000): solo se ve su franja central.
    const region = photoRegion({ left: 0.05, top: 0.16, width: 0.9, height: 0.22 }, 0.4, 4000, 3000);
    const visible = 0.4 / 0.75;
    expect(region.left).toBeCloseTo((1 - visible) / 2 + 0.05 * visible, 4);
    expect(region.width).toBeCloseTo(0.9 * visible, 4);
    expect(region.top).toBeCloseTo(0.16, 4);
    expect(region.height).toBeCloseTo(0.22, 4);
    // Sin medidas de la foto se deja igual.
    expect(photoRegion({ left: 0.1, top: 0.2, width: 0.3, height: 0.4 }, 0.4)).toEqual({ left: 0.1, top: 0.2, width: 0.3, height: 0.4 });
});
