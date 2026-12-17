import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Easing, Linking, Modal, NativeModules, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import RNFS from 'react-native-fs';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { resizePhoto } from '../utils';
import { assessIdentityPhoto } from '../utils/identity-photo-quality';
import { isDocumentPreviewReadable } from '../utils/identity-preview-reading';
import { bestMrz, documentTypeFromMrz, mrzReadable } from '../utils/identity-result';
import {
    averagePose, backToCenter, fitProblem, pickDirections, steady, turnProgress, TURN_DIRECTIONS,
    type FacePose, type TurnDirection,
} from '../utils/identity-liveness';
import type { MrzResult } from '../utils/mrz';
import { translate } from '../utils/localize';
import type { PhotoFile } from '../utils/smayta-api';
import type { IdentityCapture } from './IdentityCamera';

/**
 * Captura guiada de la verificación de identidad (docs/identidad.md del repo
 * de Smayta): documento por las dos caras, inclinación del documento y selfie
 * con prueba de vida, todo automático. Mientras se captura no hay más botón
 * que la X de cerrar; la única pulsación es «Empezar» antes de la selfie.
 */

export type DocumentSide = 'front' | 'back';
export type GuidedResult = {
    front: IdentityCapture;
    back?: IdentityCapture;
    selfie: IdentityCapture;
    frontText: string;
    backText: string;
    mrz: MrzResult | null;
    liveness: { passed: boolean; directions: TurnDirection[] };
    /** `done`: se ha inclinado hacia los dos lados; `incomplete`: no se ha podido medir del todo. */
    tilt: 'done' | 'incomplete';
    portrait?: PhotoFile;
    signature?: PhotoFile;
};

type Reader = {
    readSnapshot(path: string): Promise<string>;
    readSnapshotRegion?(path: string, left: number, top: number, width: number, height: number): Promise<string>;
    readFacePose?(path: string): Promise<FacePose | null>;
    photoHasFace?(path: string): Promise<boolean>;
    cropDocument?(path: string, passport: boolean): Promise<{ path: string; text: string } | null>;
    documentTilt?(path: string, passport: boolean): Promise<number | null>;
    documentTiltRegion?(path: string, passport: boolean, left: number, top: number, width: number, height: number): Promise<number | null>;
    cropPortrait?(path: string): Promise<string | null>;
    cropRegion?(path: string, left: number, top: number, width: number, height: number): Promise<string | null>;
};

const reader = () => (Platform.OS === 'android' ? NativeModules.SmaytaIdentityOcr as Reader | undefined : undefined);

export const SMAYTA_ORANGE = '#C0571A';
const DARK = '#1F2125';
const LIGHT = '#F5F4F2';
const GREEN = '#22A04B';
const unlink = (path?: string | null) => { if (path) void RNFS.unlink(path.replace(/^file:\/\//, '')).catch(() => undefined); };

/** Bucle de fotos de la vista previa: llama a `scan` cada `interval` ms mientras `active`. */
function useScanLoop(active: boolean, scan: (cancelled: () => boolean) => Promise<void>, interval: number) {
    const latest = useRef(scan);
    latest.current = scan;
    useEffect(() => {
        if (!active) return;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout>;
        const run = async () => {
            try {
                await latest.current(() => cancelled);
            } catch {
                // Una foto de la vista previa que falla no detiene el recorrido.
            } finally {
                if (!cancelled) timer = setTimeout(() => void run(), interval);
            }
        };
        timer = setTimeout(() => void run(), 250);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [active, interval]);
}

async function snapshot(camera: Camera | null): Promise<string | null> {
    if (!camera) return null;
    return (await camera.takeSnapshot({ quality: 85 })).path;
}

function useCameraPermission() {
    const [permission, setPermission] = useState<boolean>();
    const [foreground, setForeground] = useState(true);
    const request = useCallback(async () => {
        try {
            const granted = Platform.OS === 'android'
                ? await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA) === PermissionsAndroid.RESULTS.GRANTED
                : await Camera.requestCameraPermission() === 'granted';
            setPermission(granted);
        } catch {
            setPermission(false);
        }
    }, []);
    useEffect(() => {
        const granted = Camera.getCameraPermissionStatus() === 'granted';
        setPermission(granted ? true : undefined);
        if (!granted) void request();
        const subscription = AppState.addEventListener('change', state => {
            setForeground(state === 'active');
            if (state === 'active' && Camera.getCameraPermissionStatus() === 'granted') setPermission(true);
        });
        return () => subscription.remove();
    }, [request]);
    return { permission, foreground, request };
}

/** Píldora con la indicación de cada paso. */
export function Pill({ text, tone = 'light' }: { text: string; tone?: 'light' | 'muted' }) {
    return <View style={[styles.pill, tone === 'muted' && styles.pillMuted]}>
        <Text style={styles.pillText} accessibilityLiveRegion='polite' testID='identity-pill'>{text}</Text>
    </View>;
}

function CloseButton({ onPress, dark }: { onPress: () => void; dark: boolean }) {
    return <Pressable accessibilityRole='button' accessibilityLabel={translate('IdentityFlow.close')} onPress={onPress}
        hitSlop={16} style={[styles.close, dark && styles.closeDark]} testID='identity-close'>
        <Svg width={18} height={18} viewBox='0 0 24 24'>
            <Path d='M5 5l14 14M19 5L5 19' stroke={dark ? '#FFFFFF' : '#3A3A3A'} strokeWidth={2.2} strokeLinecap='round' />
        </Svg>
    </Pressable>;
}

function PermissionNotice({ onRetry, dark }: { onRetry: () => void; dark: boolean }) {
    return <View style={styles.permission}>
        <Text style={[styles.permissionText, dark && { color: '#FFFFFF' }]}>{translate('IdentityCapture.permission.hint')}</Text>
        <Pressable accessibilityRole='button' onPress={onRetry} style={styles.permissionButton}>
            <Text style={styles.permissionButtonText}>{translate('IdentityCapture.permission.allow')}</Text>
        </Pressable>
        <Pressable accessibilityRole='button' onPress={() => void Linking.openSettings().catch(() => undefined)}>
            <Text style={[styles.permissionLink, dark && { color: '#FFFFFF' }]}>{translate('IdentityCapture.permission.settings')}</Text>
        </Pressable>
    </View>;
}

/* ───────────── Documento ───────────── */

function documentFrame(width: number, height: number, passport: boolean) {
    const frameWidth = Math.min(width * 0.9, 520);
    const frameHeight = frameWidth / (passport ? 1.42 : 1.59);
    const x = (width - frameWidth) / 2;
    const y = Math.max(96, height * 0.16);
    return { x, y, width: frameWidth, height: frameHeight };
}

/**
 * Pasa una zona de la pantalla a la foto. La vista previa llena la pantalla
 * recortando la foto (que es más ancha): solo se ve su franja central.
 */
export function photoRegion(region: { left: number; top: number; width: number; height: number }, screenAspect: number, photoWidth?: number, photoHeight?: number) {
    if (!photoWidth || !photoHeight) return region;
    // La foto puede venir apaisada (orientación del sensor): la pantalla va en vertical.
    const photoAspect = Math.min(photoWidth, photoHeight) / Math.max(photoWidth, photoHeight);
    if (photoAspect > screenAspect) {
        const visible = screenAspect / photoAspect;
        const offset = (1 - visible) / 2;
        return { left: offset + region.left * visible, top: region.top, width: region.width * visible, height: region.height };
    }
    const visible = photoAspect / screenAspect;
    const offset = (1 - visible) / 2;
    return { left: region.left, top: offset + region.top * visible, width: region.width, height: region.height * visible };
}

/** Zona del marco en fracciones de la pantalla, con margen, para leer solo lo que hay dentro. */
export function frameRegion(frame: { x: number; y: number; width: number; height: number }, width: number, height: number) {
    const marginX = frame.width * 0.04;
    const marginY = frame.height * 0.08;
    const left = Math.max(0, (frame.x - marginX) / width);
    const top = Math.max(0, (frame.y - marginY) / height);
    const right = Math.min(1, (frame.x + frame.width + marginX) / width);
    const bottom = Math.min(1, (frame.y + frame.height + marginY) / height);
    return { left, top, width: right - left, height: bottom - top };
}

function roundedRect(x: number, y: number, w: number, h: number, r: number) {
    return `M${x + r} ${y} H${x + w - r} Q${x + w} ${y} ${x + w} ${y + r} V${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} H${x + r} Q${x} ${y + h} ${x} ${y + h - r} V${y + r} Q${x} ${y} ${x + r} ${y} Z`;
}

function DocumentStep({ side, passport, onClose, onCaptured }: {
    side: DocumentSide;
    passport: boolean;
    onClose: () => void;
    onCaptured: (capture: IdentityCapture, text: string) => void;
}) {
    const device = useCameraDevice('back');
    const { width, height } = useWindowDimensions();
    const { permission, foreground, request } = useCameraPermission();
    const camera = useRef<Camera>(null);
    const [previewStarted, setPreviewStarted] = useState(false);
    const [processing, setProcessing] = useState<string | null>(null);
    const [flipping, setFlipping] = useState(side === 'back');
    const [late, setLate] = useState(false);
    const texts = useRef<string[]>([]);
    const ocr = reader();
    const frame = documentFrame(width, height, passport);

    useEffect(() => {
        if (!flipping) return;
        const timer = setTimeout(() => setFlipping(false), 2200);
        return () => clearTimeout(timer);
    }, [flipping]);
    useEffect(() => {
        if (!previewStarted || processing) return;
        setLate(false);
        const timer = setTimeout(() => setLate(true), 12000);
        return () => clearTimeout(timer);
    }, [previewStarted, processing]);

    const capture = async (snapshotText: string) => {
        const photo = await camera.current!.takePhoto({ flash: 'off' });
        const original = photo.path.replace(/^file:\/\//, '');
        // Primero la zona del marco: la foto entera lleva mucho fondo y el marco no está en el centro.
        const region = photoRegion(frameRegion(frame, width, height), width / height, photo.width, photo.height);
        const framed = ocr?.cropRegion
            ? await ocr.cropRegion(original, region.left, region.top, region.width, region.height).catch(() => null)
            : null;
        const source = framed ?? original;
        let cropPath: string | undefined;
        let cropText = '';
        if (ocr?.cropDocument) {
            const candidate = await ocr.cropDocument(source, passport).catch(() => null);
            const usable = candidate && (side === 'front' && !passport
                ? isDocumentPreviewReadable(candidate.text, 'front', false)
                : isDocumentPreviewReadable(candidate.text, side, passport) || mrzReadable(candidate.text));
            if (candidate && usable) {
                cropPath = candidate.path;
                cropText = candidate.text;
            } else if (candidate) unlink(candidate.path);
        }
        // Siempre se vuelve a guardar como un JPEG normal y de tamaño acotado antes de enviarla.
        const base = cropPath ?? source;
        const uri = await resizePhoto(`file://${base}`, 1800).catch(() => `file://${base}`);
        const kept = uri.replace(/^file:\/\//, '');
        if (kept !== original) unlink(original);
        if (framed && kept !== framed) unlink(framed);
        if (cropPath && kept !== cropPath) unlink(cropPath);
        setProcessing(uri);
        const assessment = await assessIdentityPhoto(uri);
        const allText = [cropText, snapshotText, ...texts.current].filter(Boolean).join('\n');
        // Un momento con el marco en verde y «Procesando el documento...».
        await new Promise(resolve => setTimeout(resolve, 900));
        onCaptured({ photo: { uri, name: `${side}.jpg`, type: 'image/jpeg' }, assessment, cropped: Boolean(cropPath), documentRead: true }, allText);
    };

    useScanLoop(Boolean(ocr && permission && device && previewStarted && foreground && !processing && !flipping), async cancelled => {
        const path = await snapshot(camera.current);
        if (!path) return;
        try {
            // El marco está arriba, no en el centro de la pantalla: se lee solo su zona.
            const region = frameRegion(frame, width, height);
            const text = ocr!.readSnapshotRegion
                ? await ocr!.readSnapshotRegion(path, region.left, region.top, region.width, region.height)
                : await ocr!.readSnapshot(path);
            if (cancelled()) return;
            const readable = side === 'front' && !passport
                ? isDocumentPreviewReadable(text, 'front', false)
                : isDocumentPreviewReadable(text, side, passport) || mrzReadable(text);
            if (!readable) return;
            texts.current = [text, ...texts.current].slice(0, 3);
            setProcessing('');
            try {
                await capture(text);
            } catch {
                setProcessing(null);
            }
        } finally {
            unlink(path);
        }
    }, 600);

    const pill = processing !== null ? 'IdentityFlow.doc.processing' : flipping ? 'IdentityFlow.doc.flip' : late ? 'IdentityFlow.doc.help' : 'IdentityFlow.doc.fit';
    const mask = `M0 0 H${width} V${height} H0 Z ${roundedRect(frame.x, frame.y, frame.width, frame.height, 14)}`;
    return <View style={[styles.fill, { backgroundColor: DARK }]} testID={`identity-document-${side}`}>
        {permission && device && <Camera ref={camera} device={device} style={StyleSheet.absoluteFill} isActive={foreground && !processing}
            photo androidPreviewViewType='texture-view' onPreviewStarted={() => setPreviewStarted(true)}
            onPreviewStopped={() => setPreviewStarted(false)} />}
        <Svg pointerEvents='none' style={StyleSheet.absoluteFill} width={width} height={height}>
            <Path d={mask} fill={DARK} fillRule='evenodd' />
            <Path d={roundedRect(frame.x, frame.y, frame.width, frame.height, 14)} fill='none'
                stroke={processing !== null ? GREEN : '#FFFFFF'} strokeWidth={processing !== null ? 4 : 2} testID='identity-document-frame' />
        </Svg>
        {processing ? <Animated.Image source={{ uri: processing }} resizeMode='cover'
            style={{ position: 'absolute', left: frame.x + 4, top: frame.y + 4, width: frame.width - 8, height: frame.height - 8, borderRadius: 11 }} /> : null}
        {permission && !previewStarted && <ActivityIndicator color='#FFFFFF' size='large' style={styles.centerSpinner} />}
        {permission === false ? <PermissionNotice onRetry={() => void request()} dark /> :
            <View style={[styles.pillRow, { top: frame.y + frame.height + 18 }]}><Pill text={translate(pill)} /></View>}
        <CloseButton onPress={onClose} dark />
    </View>;
}

/* ───────────── Inclinación ───────────── */

/** Tiempo para volver a la postura del principio antes de aceptar cualquier cara de frente para la foto final. */
const FINAL_GRACE_MS = 6000;

const TILT_FULL = 0.08;
const BOXES = 10;

function CardIllustration({ swing }: { swing: Animated.Value }) {
    const rotateY = swing.interpolate({ inputRange: [-1, 1], outputRange: ['-28deg', '28deg'] });
    return <Animated.View style={{ transform: [{ perspective: 700 }, { rotateY }] }}>
        <Svg width={220} height={140} viewBox='0 0 220 140'>
            <Rect x={2} y={2} width={216} height={136} rx={12} fill='#D9D9DE' />
            <Rect x={18} y={24} width={62} height={80} rx={6} fill='#8E8E96' />
            <Circle cx={49} cy={52} r={15} fill='#D9D9DE' />
            <Path d='M24 104c4-22 46-22 50 0z' fill='#D9D9DE' />
            {[30, 48, 66, 84, 102].map((y, i) => <Rect key={y} x={96} y={y} width={i % 2 ? 80 : 104} height={8} rx={3} fill='#8E8E96' />)}
        </Svg>
    </Animated.View>;
}

function TiltColumn({ filled, x, y, height }: { filled: number; x: number; y: number; height: number }) {
    const box = (height - 8) / BOXES;
    return <G>
        {Array.from({ length: BOXES }, (_, i) => <Rect key={i} x={x} y={y + 4 + i * box + 1.5} width={11} height={box - 3} rx={2.5}
            fill={BOXES - i <= filled ? GREEN : 'transparent'} stroke={BOXES - i <= filled ? GREEN : '#FFFFFF'} strokeWidth={1.4} />)}
    </G>;
}

function ProgressRing({ progress, size = 44, color = '#FFFFFF' }: { progress: number; size?: number; color?: string }) {
    const r = size / 2 - 3;
    const length = 2 * Math.PI * r;
    return <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke='rgba(255,255,255,0.35)' strokeWidth={3} fill='none' />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={3} fill='none' strokeDasharray={`${length * progress} ${length}`}
            strokeLinecap='round' transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </Svg>;
}

function TiltStep({ passport, onClose, onDone }: { passport: boolean; onClose: () => void; onDone: (state: 'done' | 'incomplete') => void }) {
    const device = useCameraDevice('back');
    const { width, height } = useWindowDimensions();
    const { permission, foreground } = useCameraPermission();
    const camera = useRef<Camera>(null);
    const [previewStarted, setPreviewStarted] = useState(false);
    const [illustration, setIllustration] = useState(true);
    const [left, setLeft] = useState(0);
    const [right, setRight] = useState(0);
    const finished = useRef(false);
    const swing = useRef(new Animated.Value(0)).current;
    const ocr = reader();
    const frame = documentFrame(width, height, passport);

    useEffect(() => {
        const loop = Animated.loop(Animated.sequence([
            Animated.timing(swing, { toValue: 1, duration: 500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.timing(swing, { toValue: -1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.timing(swing, { toValue: 0, duration: 400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]));
        loop.start();
        const timer = setTimeout(() => setIllustration(false), 1700);
        return () => { loop.stop(); clearTimeout(timer); };
    }, [swing]);
    const finish = useCallback((state: 'done' | 'incomplete') => {
        if (finished.current) return;
        finished.current = true;
        onDone(state);
    }, [onDone]);
    useEffect(() => {
        // Sin el detector nativo, o si el contorno no se encuentra, no se bloquea el recorrido.
        if (!ocr?.documentTilt) {
            const timer = setTimeout(() => finish('incomplete'), 2500);
            return () => clearTimeout(timer);
        }
        const timer = setTimeout(() => finish('incomplete'), 20000);
        return () => clearTimeout(timer);
    }, [ocr, finish]);
    useEffect(() => {
        if (left >= BOXES && right >= BOXES) {
            const timer = setTimeout(() => finish('done'), 400);
            return () => clearTimeout(timer);
        }
    }, [left, right, finish]);

    useScanLoop(Boolean(ocr?.documentTilt && permission && device && previewStarted && foreground && !illustration), async cancelled => {
        const path = await snapshot(camera.current);
        if (!path) return;
        try {
            // Como en la lectura del documento, solo la zona del marco (que va arriba).
            const region = frameRegion(frame, width, height);
            const tilt = ocr!.documentTiltRegion
                ? await ocr!.documentTiltRegion(path, passport, region.left, region.top, region.width, region.height)
                : await ocr!.documentTilt!(path, passport);
            if (cancelled() || tilt === null || tilt === undefined) return;
            const filled = Math.min(BOXES, Math.round(Math.abs(tilt) / TILT_FULL * BOXES));
            if (tilt > 0) setRight(current => Math.max(current, filled));
            else setLeft(current => Math.max(current, filled));
        } finally {
            unlink(path);
        }
    }, 350);

    const mask = `M0 0 H${width} V${height} H0 Z ${roundedRect(frame.x, frame.y, frame.width, frame.height, 14)}`;
    return <View style={[styles.fill, { backgroundColor: DARK }]} testID='identity-tilt'>
        {permission && device && !illustration && <Camera ref={camera} device={device} style={StyleSheet.absoluteFill} isActive={foreground}
            androidPreviewViewType='texture-view' onPreviewStarted={() => setPreviewStarted(true)} onPreviewStopped={() => setPreviewStarted(false)} />}
        <Svg pointerEvents='none' style={StyleSheet.absoluteFill} width={width} height={height}>
            <Path d={mask} fill={DARK} fillRule='evenodd' />
            <Path d={roundedRect(frame.x, frame.y, frame.width, frame.height, 14)} fill='none' stroke={GREEN} strokeWidth={4} />
            <TiltColumn filled={left} x={frame.x + 8} y={frame.y + 6} height={frame.height - 12} />
            <TiltColumn filled={right} x={frame.x + frame.width - 19} y={frame.y + 6} height={frame.height - 12} />
        </Svg>
        {illustration && <View style={[styles.illustration, { top: frame.y, height: frame.height }]} testID='identity-tilt-illustration'>
            <CardIllustration swing={swing} />
        </View>}
        <View style={[styles.pillRow, { top: frame.y + frame.height + 18 }]}><Pill text={translate('IdentityFlow.doc.tilt')} /></View>
        {!illustration && <View style={styles.bottomRing}><ProgressRing progress={(left + right) / (2 * BOXES)} /></View>}
        <CloseButton onPress={onClose} dark />
    </View>;
}

/* ───────────── Selfie ───────────── */

function IntroIcon({ kind }: { kind: 'light' | 'face' | 'eyes' }) {
    return <View>
        <Svg width={34} height={34} viewBox='0 0 34 34'>
            {kind === 'light' && <G stroke='#444' strokeWidth={1.6} fill='none' strokeLinecap='round'>
                <Circle cx={17} cy={17} r={6} />
                {[0, 45, 90, 135, 180, 225, 270, 315].map(a => <Path key={a} d='M17 4v4' transform={`rotate(${a} 17 17)`} />)}
            </G>}
            {kind === 'face' && <G stroke='#444' strokeWidth={1.6} fill='none' strokeLinecap='round'>
                <Path d='M17 4c6 0 10 5 10 12s-4 14-10 14S7 23 7 16 11 4 17 4z' />
                <Path d='M13 15h.01M21 15h.01M17 16v5M14 25h6' />
            </G>}
            {kind === 'eyes' && <G stroke='#444' strokeWidth={1.6} fill='none' strokeLinecap='round'>
                <Rect x={9} y={6} width={16} height={24} rx={3} />
                <Circle cx={17} cy={12} r={2.5} />
                <Path d='M3 12h4M27 12h4' />
            </G>}
        </Svg>
        <View style={styles.introCheck}>
            <Svg width={10} height={10} viewBox='0 0 24 24'><Path d='M5 12l5 5 9-10' stroke='#FFFFFF' strokeWidth={3.5} fill='none' strokeLinecap='round' strokeLinejoin='round' /></Svg>
        </View>
    </View>;
}

function SelfieIntro({ onStart, onClose }: { onStart: () => void; onClose: () => void }) {
    return <View style={[styles.fill, styles.intro]} testID='identity-selfie-intro'>
        <Text style={styles.introTitle}>{translate('IdentityFlow.selfie.title')}</Text>
        <Text style={styles.introSubtitle}>{translate('IdentityFlow.selfie.prepare')}</Text>
        {(['light', 'face', 'eyes'] as const).map(kind => <View key={kind} style={styles.introRow}>
            <IntroIcon kind={kind} />
            <Text style={styles.introText}>{translate(`IdentityFlow.selfie.${kind === 'face' ? 'accessories' : kind}`)}</Text>
        </View>)}
        <Pressable accessibilityRole='button' onPress={onStart} style={styles.startButton} testID='identity-selfie-start'>
            <Text style={styles.startText}>{translate('IdentityFlow.selfie.start')}</Text>
        </Pressable>
        <CloseButton onPress={onClose} dark={false} />
    </View>;
}

/** Icono de una cara mirando hacia `direction` (o de frente). */
function FaceIcon({ size, direction }: { size: number; direction?: TurnDirection }) {
    const dx = direction === 'left' ? -9 : direction === 'right' ? 9 : 0;
    const dy = direction === 'up' ? -8 : direction === 'down' ? 8 : 0;
    return <Svg width={size} height={size} viewBox='0 0 100 100'>
        <Path d={`M50 12c18 0 27 13 27 33s-10 43-27 43-27-23-27-43 9-33 27-33z`} stroke='#FFFFFF' strokeWidth={4} fill='none' />
        <Circle cx={39 + dx} cy={44 + dy} r={3.6} fill='#FFFFFF' />
        <Circle cx={61 + dx} cy={44 + dy} r={3.6} fill='#FFFFFF' />
        <Path d={`M${50 + dx} ${46 + dy}v${14}`} stroke='#FFFFFF' strokeWidth={4} strokeLinecap='round' />
        <Path d={`M${40 + dx} ${71 + dy}q10 3 20 0`} stroke='#FFFFFF' strokeWidth={4} fill='none' strokeLinecap='round' />
    </Svg>;
}

const DIRECTION_ANGLE: Record<TurnDirection, number> = { up: -90, right: 0, down: 90, left: 180 };

function arcPath(cx: number, cy: number, r: number, center: number, span: number) {
    const start = (center - span / 2) * Math.PI / 180;
    const end = (center + span / 2) * Math.PI / 180;
    const p = (a: number) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`;
    return `M${p(start)} A${r} ${r} 0 0 1 ${p(end)}`;
}

type SelfiePhase = 'preparing' | 'fit' | 'still' | 'turn' | 'final' | 'processing' | 'done';
const STILL_FRAMES = 5;

function SelfieStep({ onClose, onDone }: { onClose: () => void; onDone: (capture: IdentityCapture, directions: TurnDirection[], passed: boolean) => void }) {
    const device = useCameraDevice('front');
    const { width, height } = useWindowDimensions();
    const { permission, foreground, request } = useCameraPermission();
    const camera = useRef<Camera>(null);
    const [previewStarted, setPreviewStarted] = useState(false);
    const [phase, setPhase] = useState<SelfiePhase>('preparing');
    const [fit, setFit] = useState<ReturnType<typeof fitProblem>>('noFace');
    const [stillCount, setStillCount] = useState(0);
    const [directions, setDirections] = useState<TurnDirection[]>(() => pickDirections());
    const [turnIndex, setTurnIndex] = useState(0);
    const [progress, setProgress] = useState(0);
    const [noFacePhoto, setNoFacePhoto] = useState(false);
    const baseline = useRef<FacePose | null>(null);
    const stillPoses = useRef<FacePose[]>([]);
    const previous = useRef<FacePose | null>(null);
    const hits = useRef(0);
    const turnStarted = useRef(Date.now());
    const finalStarted = useRef(0);
    const ocr = reader();
    const tracks = Boolean(ocr?.readFacePose);

    // Grande y a media altura: se ve la cara con el móvil derecho, sin inclinarlo ni alejarlo.
    const diameter = Math.min(width * 0.8, height * 0.5, 480);
    const cx = width / 2;
    const cy = Math.max(height * 0.4, 70 + diameter / 2);
    const r = diameter / 2;

    useEffect(() => {
        if (phase !== 'preparing' || !previewStarted) return;
        const timer = setTimeout(() => setPhase('fit'), 1200);
        return () => clearTimeout(timer);
    }, [phase, previewStarted]);
    useEffect(() => {
        // Sin detector de caras (iOS) no hay prueba de vida: se hace la foto de frente y la revisa una persona.
        if (tracks || phase !== 'fit') return;
        const timer = setTimeout(() => setPhase('final'), 2500);
        return () => clearTimeout(timer);
    }, [tracks, phase]);

    const takeSelfie = async () => {
        try {
            // La foto se hace antes de tapar la cámara: si se quita la vista mientras dispara, VisionCamera cierra la app.
            const shot = await camera.current!.takePhoto({ flash: 'off' });
            setPhase('processing');
            const original = shot.path.replace(/^file:\/\//, '');
            const hasFace = ocr?.photoHasFace ? await ocr.photoHasFace(original).catch(() => false) : undefined;
            if (hasFace === false) {
                unlink(original);
                setNoFacePhoto(true);
                hits.current = 0;
                setPhase('final');
                return;
            }
            const uri = await resizePhoto(`file://${original}`, 1800).catch(() => `file://${original}`);
            if (uri.replace(/^file:\/\//, '') !== original) unlink(original);
            const assessment = await assessIdentityPhoto(uri);
            setPhase('done');
            await new Promise(resolve => setTimeout(resolve, 900));
            onDone({ photo: { uri, name: 'selfie.jpg', type: 'image/jpeg' }, assessment, ...(hasFace === undefined ? {} : { faceVerified: hasFace }) },
                directions, tracks && hasFace === true);
        } catch {
            hits.current = 0;
            setPhase('final');
        }
    };

    useScanLoop(Boolean(tracks && permission && device && previewStarted && foreground && ['fit', 'still', 'turn', 'final'].includes(phase)), async cancelled => {
        const path = await snapshot(camera.current);
        if (!path) return;
        let pose: FacePose | null = null;
        try {
            pose = await ocr!.readFacePose!(path);
        } finally {
            unlink(path);
        }
        if (cancelled()) return;
        if (phase === 'fit') {
            const problem = fitProblem(pose);
            setFit(problem);
            hits.current = problem ? 0 : hits.current + 1;
            if (hits.current >= 2) {
                hits.current = 0;
                stillPoses.current = [];
                previous.current = pose;
                setStillCount(0);
                setPhase('still');
            }
        } else if (phase === 'still') {
            const problem = fitProblem(pose);
            if (problem) {
                setFit(problem);
                setStillCount(0);
                stillPoses.current = [];
                setPhase('fit');
                return;
            }
            if (steady(previous.current, pose)) {
                stillPoses.current.push(pose!);
                setStillCount(stillPoses.current.length);
            } else {
                stillPoses.current = [];
                setStillCount(0);
            }
            previous.current = pose;
            if (stillPoses.current.length >= STILL_FRAMES) {
                baseline.current = averagePose(stillPoses.current);
                hits.current = 0;
                turnStarted.current = Date.now();
                setProgress(0);
                setTurnIndex(0);
                setPhase('turn');
            }
        } else if (phase === 'turn' && baseline.current) {
            const direction = directions[turnIndex];
            const value = turnProgress(direction, pose, baseline.current);
            setProgress(current => Math.max(current * 0.6, value));
            hits.current = value >= 1 ? hits.current + 1 : 0;
            if (hits.current >= 2) {
                hits.current = 0;
                setProgress(0);
                turnStarted.current = Date.now();
                if (turnIndex + 1 >= directions.length) setPhase('final');
                else setTurnIndex(turnIndex + 1);
            } else if (Date.now() - turnStarted.current > 15000) {
                // Si un lado no se consigue en 15 s, se cambia una vez por el que no se había pedido.
                const unused = TURN_DIRECTIONS.find(d => !directions.includes(d));
                if (unused) {
                    setDirections(directions.map((d, i) => (i === turnIndex ? unused : d)));
                    turnStarted.current = Date.now();
                }
            }
        } else if (phase === 'final' && baseline.current) {
            if (!finalStarted.current) finalStarted.current = Date.now();
            // Si a los 6 s no vuelve justo a la postura del principio, basta con una cara de frente en el círculo.
            const late = Date.now() - finalStarted.current > FINAL_GRACE_MS;
            const ready = backToCenter(pose, baseline.current) || (late && !fitProblem(pose));
            hits.current = ready ? hits.current + 1 : 0;
            if (hits.current >= 2) {
                hits.current = 0;
                await takeSelfie();
            }
        }
    }, 300);

    useEffect(() => {
        if (tracks || phase !== 'final' || !previewStarted) return;
        void takeSelfie();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tracks, phase, previewStarted]);

    const direction = directions[turnIndex];
    const pill = phase === 'preparing' ? 'IdentityFlow.selfie.preparing'
        : phase === 'fit' ? fit === 'closer' ? 'IdentityFlow.selfie.closer' : fit === 'farther' ? 'IdentityFlow.selfie.farther'
            : fit === 'center' ? 'IdentityFlow.selfie.center' : 'IdentityFlow.selfie.noFace'
            : phase === 'still' ? 'IdentityFlow.selfie.still'
                : phase === 'turn' ? 'IdentityFlow.selfie.turn'
                    : phase === 'final' ? noFacePhoto ? 'IdentityFlow.selfie.noFacePhoto' : 'IdentityFlow.selfie.center' : null;
    // La cámara sigue montada mientras se procesa (solo se tapa): quitarla con una foto o captura en curso cierra la app.
    const showCamera = permission && device;
    const overlayFace = phase === 'preparing' || phase === 'turn';
    const overlayOpacity = phase === 'preparing' ? 1 : 0.78 * (1 - Math.min(1, progress));
    const ring = 2 * Math.PI * (r + 5);
    const ringProgress = phase === 'still' ? stillCount / STILL_FRAMES : phase === 'turn' || phase === 'final' ? 1 : 0;
    const mask = `M0 0 H${width} V${height} H0 Z M${cx - r} ${cy} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;

    return <View style={[styles.fill, { backgroundColor: LIGHT }]} testID='identity-selfie'>
        {showCamera && <Camera ref={camera} device={device} style={StyleSheet.absoluteFill} isActive={foreground && phase !== 'done'} photo
            androidPreviewViewType='texture-view' onPreviewStarted={() => setPreviewStarted(true)} onPreviewStopped={() => setPreviewStarted(false)} />}
        {phase !== 'processing' && phase !== 'done' && <Svg pointerEvents='none' style={StyleSheet.absoluteFill} width={width} height={height}>
            <Path d={mask} fill={LIGHT} fillRule='evenodd' />
            {overlayFace && <Circle cx={cx} cy={cy} r={r} fill={`rgba(70,66,64,${overlayOpacity})`} />}
            <Circle cx={cx} cy={cy} r={r + 5} stroke={phase === 'preparing' ? '#E4CFC2' : '#EBD5C8'} strokeWidth={5} fill='none'
                strokeDasharray={phase === 'preparing' ? '46 8' : undefined} />
            {ringProgress > 0 && <Circle cx={cx} cy={cy} r={r + 5} stroke={SMAYTA_ORANGE} strokeWidth={5} fill='none'
                strokeDasharray={`${ring * ringProgress} ${ring}`} transform={`rotate(-90 ${cx} ${cy})`} testID='identity-selfie-ring' />}
            {phase === 'turn' && direction && <G testID={`identity-turn-${direction}`}>
                <Path d={arcPath(cx, cy, r + 22, DIRECTION_ANGLE[direction], 64)} stroke='#EEC3A6' strokeWidth={22} fill='none' />
                <Path d={arcPath(cx, cy, r + 22, DIRECTION_ANGLE[direction] - 32 + 32 * Math.min(1, progress), 64 * Math.min(1, progress))}
                    stroke={SMAYTA_ORANGE} strokeWidth={22} fill='none' />
            </G>}
        </Svg>}
        {overlayFace && phase !== 'processing' && <View pointerEvents='none'
            style={[styles.faceIcon, { left: cx - r * 0.55, top: cy - r * 0.6, opacity: phase === 'preparing' ? 1 : Math.max(0, 1 - progress * 1.4) }]}>
            <FaceIcon size={r * 1.1} direction={phase === 'turn' ? direction : undefined} />
        </View>}
        {phase === 'processing' && <View style={[styles.processing, { backgroundColor: LIGHT }]}>
            <ActivityIndicator color={SMAYTA_ORANGE} />
            <Text style={styles.processingText}>{translate('IdentityFlow.selfie.processing')}</Text>
        </View>}
        {phase === 'done' && <View style={[styles.processing, { backgroundColor: LIGHT }]} testID='identity-selfie-done'>
            <Svg width={76} height={76} viewBox='0 0 76 76'>
                <Circle cx={38} cy={38} r={35} stroke={GREEN} strokeWidth={3} fill='none' />
                <Path d='M24 39l10 10 19-21' stroke={GREEN} strokeWidth={3.5} fill='none' strokeLinecap='round' strokeLinejoin='round' />
            </Svg>
        </View>}
        {permission === false ? <PermissionNotice onRetry={() => void request()} dark={false} /> :
            pill && <View style={[styles.pillRow, { top: cy + r + 46 }]}><Pill text={translate(pill)} tone='muted' /></View>}
        {phase !== 'processing' && phase !== 'done' && <CloseButton onPress={onClose} dark={false} />}
    </View>;
}

/* ───────────── Recorrido ───────────── */

type Stage = { kind: 'document'; side: DocumentSide } | { kind: 'tilt' } | { kind: 'selfieIntro' } | { kind: 'selfie' } | { kind: 'finishing' };

/** Zona de la firma en el anverso del TIE recortado (fracciones del ancho y del alto). */
const TIE_SIGNATURE = { left: 0.27, top: 0.66, width: 0.38, height: 0.27 };

export function IdentityGuidedCapture({ passport, documentType, onClose, onDone }: {
    passport: boolean;
    documentType: string;
    onClose: () => void;
    onDone: (result: GuidedResult) => void;
}) {
    const [stage, setStage] = useState<Stage>({ kind: 'document', side: 'front' });
    const result = useRef<Partial<GuidedResult>>({ frontText: '', backText: '' });

    const close = () => {
        for (const capture of [result.current.front, result.current.back]) unlink(capture?.photo.uri);
        onClose();
    };

    const finish = async (selfie: IdentityCapture, directions: TurnDirection[], passed: boolean) => {
        setStage({ kind: 'finishing' });
        const current = result.current;
        const ocr = reader();
        const front = current.front!;
        const frontPath = front.photo.uri.replace(/^file:\/\//, '');
        const portraitPath = ocr?.cropPortrait ? await ocr.cropPortrait(frontPath).catch(() => null) : null;
        // La firma solo en el TIE recortado: su sitio en la tarjeta es fijo.
        const mrz = bestMrz([passport ? current.frontText : current.backText]);
        // El tipo que se lee en la MRZ manda sobre el elegido (un TIE con «DNI» marcado sigue siendo un TIE).
        const readType = documentTypeFromMrz(mrz) ?? documentType;
        const signaturePath = ocr?.cropRegion && readType === 'nie' && front.cropped
            ? await ocr.cropRegion(frontPath, TIE_SIGNATURE.left, TIE_SIGNATURE.top, TIE_SIGNATURE.width, TIE_SIGNATURE.height).catch(() => null)
            : null;
        onDone({
            front,
            back: current.back,
            selfie,
            frontText: current.frontText ?? '',
            backText: current.backText ?? '',
            mrz,
            liveness: { passed, directions },
            tilt: current.tilt ?? 'incomplete',
            ...(portraitPath ? { portrait: { uri: `file://${portraitPath}`, name: 'portrait.jpg', type: 'image/jpeg' } } : {}),
            ...(signaturePath ? { signature: { uri: `file://${signaturePath}`, name: 'signature.jpg', type: 'image/jpeg' } } : {}),
        });
    };

    return <Modal animationType='slide' onRequestClose={close} statusBarTranslucent>
        {stage.kind === 'document' && <DocumentStep key={stage.side} side={stage.side} passport={passport} onClose={close}
            onCaptured={(capture, text) => {
                if (stage.side === 'front') {
                    result.current.front = capture;
                    result.current.frontText = text;
                    setStage({ kind: 'tilt' });
                } else {
                    result.current.back = capture;
                    result.current.backText = text;
                    setStage({ kind: 'selfieIntro' });
                }
            }} />}
        {stage.kind === 'tilt' && <TiltStep passport={passport} onClose={close} onDone={state => {
            result.current.tilt = state;
            setStage(passport ? { kind: 'selfieIntro' } : { kind: 'document', side: 'back' });
        }} />}
        {stage.kind === 'selfieIntro' && <SelfieIntro onClose={close} onStart={() => setStage({ kind: 'selfie' })} />}
        {stage.kind === 'selfie' && <SelfieStep onClose={close} onDone={(capture, directions, passed) => void finish(capture, directions, passed)} />}
        {stage.kind === 'finishing' && <View style={[styles.fill, styles.processing, { backgroundColor: LIGHT }]}>
            <ActivityIndicator color={SMAYTA_ORANGE} />
        </View>}
    </Modal>;
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    close: { position: 'absolute', top: 44, right: 18, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    closeDark: { backgroundColor: 'rgba(255,255,255,0.12)' },
    pillRow: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
    pill: { backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
    pillMuted: { backgroundColor: '#E9E6E3' },
    pillText: { color: '#1A1A1A', fontSize: 16, textAlign: 'center' },
    centerSpinner: { position: 'absolute', top: '45%', alignSelf: 'center' },
    illustration: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: DARK },
    bottomRing: { position: 'absolute', bottom: 64, alignSelf: 'center' },
    intro: { backgroundColor: LIGHT, paddingHorizontal: 28, paddingTop: 120 },
    introTitle: { fontSize: 28, fontWeight: '700', color: '#1A1A1A', textAlign: 'center', marginBottom: 40 },
    introSubtitle: { fontSize: 19, fontWeight: '700', color: '#1A1A1A', textAlign: 'center', marginBottom: 18 },
    introRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    introText: { flex: 1, fontSize: 16, color: '#222' },
    introCheck: { position: 'absolute', top: -2, right: -4, width: 14, height: 14, borderRadius: 7, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
    startButton: { marginTop: 36, backgroundColor: SMAYTA_ORANGE, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
    startText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
    faceIcon: { position: 'absolute' },
    processing: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 12 },
    processingText: { color: '#1A1A1A', fontSize: 15 },
    permission: { position: 'absolute', left: 24, right: 24, top: '40%', alignItems: 'center', gap: 14 },
    permissionText: { textAlign: 'center', fontSize: 16, color: '#1A1A1A' },
    permissionButton: { backgroundColor: SMAYTA_ORANGE, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 24 },
    permissionButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
    permissionLink: { color: '#1A1A1A', textDecorationLine: 'underline' },
});
