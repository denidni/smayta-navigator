import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { NativeModules, Platform } from 'react-native';
import { IdentityGuidedCapture, LicenseGuidedCapture } from '../src/components/IdentityGuidedCapture';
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

const PASSPORT = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10';
const wait = async ms => { for (let t = 0; t < ms; t += 250) await ReactTestRenderer.act(async () => { await jest.advanceTimersByTimeAsync(Math.min(250, ms - t)); }); };
const FACE = { yaw: 1, pitch: 1, centered: true, size: 0.45, noseX: 0, noseY: 0.5 };

test('como en Uber: anverso, reverso y selfie que se hace sola; sin inclinación ni giros, y el documento se detecta', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    let screen = 'front';
    let pose = null;
    NativeModules.SmaytaIdentityOcr = {
        readSnapshot: jest.fn(async () => (screen === 'front' ? FRONT : screen === 'back' ? TD1 : '')),
        cropDocument: jest.fn(async () => null),
        readFacePose: jest.fn(async () => pose),
        photoHasFace: jest.fn(async () => true),
        cropPortrait: jest.fn(async () => '/portrait.jpg'),
        cropRegion: jest.fn(async () => null),
    };
    const onDone = jest.fn();
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture onClose={jest.fn()} onDone={onDone} />); });
        expect(has(renderer, 'identity-document-front')).toBe(true);
        expect(buttons(renderer)).toEqual(['identity-close']);
        screen = 'none';
        await wait(300);
        expect(pill(renderer)).toBe('IdentityFlow.doc.fit');
        screen = 'front';
        await wait(700);
        expect(pill(renderer)).toBe('IdentityFlow.doc.processing');
        await wait(1500);

        // Justo después del anverso, el reverso: sin paso de inclinación.
        expect(has(renderer, 'identity-tilt')).toBe(false);
        expect(has(renderer, 'identity-document-back')).toBe(true);
        expect(pill(renderer)).toBe('IdentityFlow.doc.flip');
        screen = 'back';
        await wait(2500);
        await wait(2500);

        expect(has(renderer, 'identity-selfie-intro')).toBe(true);
        await act(async () => { renderer.root.findByProps({ testID: 'identity-selfie-start' }).props.onPress(); });
        await wait(1300);
        pose = { ...FACE, size: 0.18 };
        await wait(700);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.closer');
        pose = FACE;
        await wait(1000);
        expect(pill(renderer)).toBe('IdentityFlow.selfie.still');
        await wait(2500);
        // Ni giros de cabeza ni foto final aparte: quieta un momento y la foto se hace sola.
        expect(['up', 'down', 'left', 'right'].some(d => has(renderer, `identity-turn-${d}`))).toBe(false);
        expect(NativeModules.SmaytaIdentityOcr.photoHasFace).toHaveBeenCalledTimes(1);
        await wait(1200);

        expect(onDone).toHaveBeenCalledTimes(1);
        const result = onDone.mock.calls[0][0];
        expect(result.detected).toEqual({ country: 'ES', document_type: 'dni' });
        expect(result.liveness).toBeUndefined();
        expect(result.tilt).toBeUndefined();
        expect(result.mrz).toMatchObject({ surname: 'ERIKSSON', valid: true });
        expect(result.front).toMatchObject({ documentRead: true, assessment: 'clear' });
        expect(result.back).toMatchObject({ documentRead: true });
        expect(result.selfie).toMatchObject({ faceVerified: true });
        expect(result.portrait.uri).toBe('file:///portrait.jpg');
        expect(result.signature).toBeUndefined();
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

test('el pasaporte va directo a la selfie, y una selfie sin cara no se acepta', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    assessIdentityPhoto.mockResolvedValue('clear');
    let pose = null;
    NativeModules.SmaytaIdentityOcr = {
        readSnapshot: async () => PASSPORT,
        readFacePose: jest.fn(async () => pose),
        photoHasFace: jest.fn(async () => false),
    };
    const onDone = jest.fn();
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture onClose={jest.fn()} onDone={onDone} />); });
        await wait(3000);
        expect(has(renderer, 'identity-document-back')).toBe(false);
        expect(has(renderer, 'identity-selfie-intro')).toBe(true);
        await act(async () => { renderer.root.findByProps({ testID: 'identity-selfie-start' }).props.onPress(); });
        await wait(1300);
        pose = FACE;
        await wait(3500);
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

test('si no se lee, a los 8 s aparece el botón para hacer la foto a mano', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    NativeModules.SmaytaIdentityOcr = { readSnapshot: jest.fn(async () => 'NADA LEGIBLE') };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture onClose={jest.fn()} onDone={jest.fn()} />); });
        await wait(2000);
        expect(has(renderer, 'identity-document-shutter')).toBe(false);
        await wait(7000);
        expect(pill(renderer)).toBe('IdentityFlow.doc.manual');
        await act(async () => { await renderer.root.findByProps({ testID: 'identity-document-shutter' }).props.onPress(); });
        await wait(3500);
        // Una foto a mano de algo que no se ha leído pasa al reverso: la revisa una persona.
        expect(has(renderer, 'identity-document-back')).toBe(true);
    } finally {
        if (renderer) await act(async () => renderer.unmount());
        delete NativeModules.SmaytaIdentityOcr;
        os.restore();
        jest.useRealTimers();
    }
});

const LICENSE_FRONT = 'PERMISO DE CONDUCCIÓN\nREINO DE ESPAÑA\n1. ERIKSSON\n2. ANNA MARIA\n3. 12.08.1974\n4a. 15.04.2019 4c. DGT\n4b. 15.04.2033\n5. 99999999R';
const LICENSE_BACK = '9. 10. 11. 12.\nAM 15.04.19 15.04.33\nA1\nA2\nA\nB 15.04.19 15.04.33\nBE\nC1\nC1E\nC\nCE\nD1\nD1E\nD\nDE';

test('carné de conducir: las dos caras solas y la caducidad leída del campo 4b', async () => {
    jest.useFakeTimers();
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    let screen = 'front';
    NativeModules.SmaytaIdentityOcr = { readSnapshot: jest.fn(async () => (screen === 'front' ? LICENSE_FRONT : LICENSE_BACK)) };
    const onDone = jest.fn();
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<LicenseGuidedCapture onClose={jest.fn()} onDone={onDone} />); });
        await wait(300);
        expect(pill(renderer)).toBe('IdentityFlow.doc.processing');
        await wait(2000);
        expect(has(renderer, 'identity-document-back')).toBe(true);
        screen = 'back';
        await wait(5000);
        expect(onDone).toHaveBeenCalledTimes(1);
        expect(onDone.mock.calls[0][0].detected).toEqual({ country: 'ES', expires_at: '2033-04-15' });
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
    };
    const act = ReactTestRenderer.act;
    let renderer;
    try {
        await act(async () => { renderer = ReactTestRenderer.create(<IdentityGuidedCapture onClose={() => undefined} onDone={() => undefined} />); });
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
