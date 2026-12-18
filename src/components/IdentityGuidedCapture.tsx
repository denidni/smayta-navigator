import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Linking, Modal, NativeModules, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import RNFS from 'react-native-fs';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { resizePhoto } from '../utils';
import { assessIdentityPhoto } from '../utils/identity-photo-quality';
import {
    detectIdentity, detectLicense, identityBackReadable, identityFrontReadable, licenseBackReadable, licenseFrontReadable, passportReadable,
    type DetectedIdentity, type DetectedLicense,
} from '../utils/identity-documents';
import { bestMrz, mrzReadable } from '../utils/identity-result';
import { fitProblem, steady, type FacePose } from '../utils/identity-liveness';
import type { MrzResult } from '../utils/mrz';
import { translate } from '../utils/localize';
import type { PhotoFile } from '../utils/smayta-api';
import type { IdentityCapture } from './IdentityCamera';

/**
 * Captura guiada de la verificación de identidad (docs/identidad.md del repo
 * de Smayta), con los pasos del alta de conductores de Uber: el documento por
 * sus caras y una selfie, con la foto hecha sola. El país y el tipo de
 * documento se detectan; la persona no los elige. También el carné de conducir.
 */

export type DocumentSide = 'front' | 'back';
export type GuidedResult = {
    front: IdentityCapture;
    back?: IdentityCapture;
    selfie: IdentityCapture;
    frontText: string;
    backText: string;
    mrz: MrzResult | null;
    /** País y tipo leídos del documento; null si no se ha podido saber (lo elige la persona). */
    detected: DetectedIdentity | null;
    portrait?: PhotoFile;
    signature?: PhotoFile;
};

type Reader = {
    readSnapshot(path: string): Promise<string>;
    readSnapshotRegion?(path: string, left: number, top: number, width: number, height: number): Promise<string>;
    readFacePose?(path: string): Promise<FacePose | null>;
    photoHasFace?(path: string): Promise<boolean>;
    cropDocument?(path: string, passport: boolean): Promise<{ path: string; text: string } | null>;
    cropPortrait?(path: string): Promise<string | null>;
    cropRegion?(path: string, left: number, top: number, width: number, height: number): Promise<string | null>;
    normalizePhoto?(path: string, maxSide: number): Promise<string | null>;
};

/**
 * La foto derecha (la cámara la guarda tumbada, con la orientación en el EXIF)
 * y en un JPEG normal de lado mayor `maxSide`. Sin el módulo nativo, se reduce en JS.
 */
async function uprightPhoto(ocr: Reader | undefined, path: string, maxSide: number): Promise<string> {
    const upright = ocr?.normalizePhoto ? await ocr.normalizePhoto(path, maxSide).catch(() => null) : null;
    if (upright) return upright;
    const resized = await resizePhoto(`file://${path}`, maxSide).catch(() => `file://${path}`);
    return resized.replace(/^file:\/\//, '');
}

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

type DocumentKind = 'identity' | 'license';

/** Lo que se tiene que leer en cada cara para hacer la foto sola. */
function readableFor(kind: DocumentKind, side: DocumentSide, text: string): boolean {
    if (kind === 'license') return side === 'front' ? licenseFrontReadable(text) : licenseBackReadable(text);
    return side === 'front' ? identityFrontReadable(text) : identityBackReadable(text);
}

/** Tras unos segundos sin leerse, aparece un botón para hacer la foto a mano (como la cámara normal). */
const MANUAL_AFTER_MS = 8000;

function DocumentStep({ kind, side, onClose, onCaptured }: {
    kind: DocumentKind;
    side: DocumentSide;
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
    const busy = useRef(false);
    const ocr = reader();
    const frame = documentFrame(width, height, false);

    useEffect(() => {
        if (!flipping) return;
        const timer = setTimeout(() => setFlipping(false), 2200);
        return () => clearTimeout(timer);
    }, [flipping]);
    useEffect(() => {
        if (!previewStarted || processing !== null || flipping) return;
        setLate(false);
        const timer = setTimeout(() => setLate(true), MANUAL_AFTER_MS);
        return () => clearTimeout(timer);
    }, [previewStarted, processing, flipping]);

    const capture = async (snapshotText: string) => {
        const photo = await camera.current!.takePhoto({ flash: 'off' });
        const taken = photo.path.replace(/^file:\/\//, '');
        // Derecha antes de recortar: el recorte lee los píxeles tal cual, sin mirar el EXIF.
        const original = await uprightPhoto(ocr, taken, 2400);
        if (original !== taken) unlink(taken);
        // Primero la zona del marco: la foto entera lleva mucho fondo y el marco no está en el centro.
        const region = photoRegion(frameRegion(frame, width, height), width / height, photo.width, photo.height);
        const framed = ocr?.cropRegion
            ? await ocr.cropRegion(original, region.left, region.top, region.width, region.height).catch(() => null)
            : null;
        const source = framed ?? original;
        const passport = kind === 'identity' && side === 'front' && passportReadable(snapshotText);
        let cropPath: string | undefined;
        let cropText = '';
        if (ocr?.cropDocument) {
            const candidate = await ocr.cropDocument(source, passport).catch(() => null);
            if (candidate && (readableFor(kind, side, candidate.text) || mrzReadable(candidate.text))) {
                cropPath = candidate.path;
                cropText = candidate.text;
            } else if (candidate) unlink(candidate.path);
        }
        // Siempre se vuelve a guardar como un JPEG normal y de tamaño acotado antes de enviarla.
        const base = cropPath ?? source;
        const kept = await uprightPhoto(ocr, base, 1800);
        const uri = `file://${kept}`;
        if (base !== kept && base !== original && base !== framed && base !== cropPath) unlink(base);
        if (kept !== original) unlink(original);
        if (framed && kept !== framed) unlink(framed);
        if (cropPath && kept !== cropPath) unlink(cropPath);
        setProcessing(uri);
        const assessment = await assessIdentityPhoto(uri);
        const allText = [cropText, snapshotText, ...texts.current].filter(Boolean).join('\n');
        // Un momento con el marco en verde y «Procesando el documento...».
        await new Promise(resolve => setTimeout(resolve, 900));
        onCaptured({ photo: { uri, name: `${side}.jpg`, type: 'image/jpeg' }, assessment, cropped: Boolean(cropPath),
            documentRead: readableFor(kind, side, allText) }, allText);
    };

    const shoot = async (text: string) => {
        if (busy.current) return;
        busy.current = true;
        setProcessing('');
        try {
            await capture(text);
        } catch {
            setProcessing(null);
        } finally {
            busy.current = false;
        }
    };

    useScanLoop(Boolean(ocr && permission && device && previewStarted && foreground && processing === null && !flipping), async cancelled => {
        const path = await snapshot(camera.current);
        if (!path) return;
        try {
            // El marco está arriba, no en el centro de la pantalla: se lee solo su zona.
            const region = frameRegion(frame, width, height);
            const text = ocr!.readSnapshotRegion
                ? await ocr!.readSnapshotRegion(path, region.left, region.top, region.width, region.height)
                : await ocr!.readSnapshot(path);
            if (cancelled()) return;
            if (text) texts.current = [text, ...texts.current].slice(0, 3);
            if (!readableFor(kind, side, text)) return;
            await shoot(text);
        } finally {
            unlink(path);
        }
    }, 600);

    const pill = processing !== null ? 'IdentityFlow.doc.processing' : flipping ? 'IdentityFlow.doc.flip'
        : late ? 'IdentityFlow.doc.manual' : `IdentityFlow.doc.${kind === 'license' ? 'license' : 'fit'}${side === 'back' ? 'Back' : ''}`;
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
        {(late || !ocr) && previewStarted && processing === null && !flipping && <Pressable accessibilityRole='button'
            accessibilityLabel={translate('IdentityFlow.doc.shutter')} onPress={() => void shoot(texts.current[0] ?? '')}
            style={styles.shutter} testID='identity-document-shutter'>
            <View style={styles.shutterInner} />
        </Pressable>}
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

type SelfiePhase = 'preparing' | 'fit' | 'still' | 'processing' | 'done';
const STILL_FRAMES = 4;

/**
 * Selfie como en el alta de Uber: la cara dentro del círculo, quieta un
 * momento, y la foto se hace sola. Sin giros de cabeza: la cara la compara
 * Smayta con la del documento.
 */
function SelfieStep({ onClose, onDone }: { onClose: () => void; onDone: (capture: IdentityCapture) => void }) {
    const device = useCameraDevice('front');
    const { width, height } = useWindowDimensions();
    const { permission, foreground, request } = useCameraPermission();
    const camera = useRef<Camera>(null);
    const [previewStarted, setPreviewStarted] = useState(false);
    const [phase, setPhase] = useState<SelfiePhase>('preparing');
    const [fit, setFit] = useState<ReturnType<typeof fitProblem>>('noFace');
    const [stillCount, setStillCount] = useState(0);
    const [noFacePhoto, setNoFacePhoto] = useState(false);
    const stillPoses = useRef<FacePose[]>([]);
    const previous = useRef<FacePose | null>(null);
    const hits = useRef(0);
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
                stillPoses.current = [];
                setStillCount(0);
                setPhase('fit');
                return;
            }
            // Derecha y en un JPEG normal: el servidor no pudo abrir la selfie tal como la guarda la cámara.
            const kept = await uprightPhoto(ocr, original, 1800);
            const uri = `file://${kept}`;
            if (kept !== original) unlink(original);
            const assessment = await assessIdentityPhoto(uri);
            setPhase('done');
            await new Promise(resolve => setTimeout(resolve, 900));
            onDone({ photo: { uri, name: 'selfie.jpg', type: 'image/jpeg' }, assessment, ...(hasFace === undefined ? {} : { faceVerified: hasFace }) });
        } catch {
            hits.current = 0;
            setPhase('fit');
        }
    };

    useEffect(() => {
        // Sin detector de caras (iOS): la foto se hace a los 2,5 s y la revisa una persona.
        if (tracks || phase !== 'fit') return;
        const timer = setTimeout(() => void takeSelfie(), 2500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tracks, phase]);

    useScanLoop(Boolean(tracks && permission && device && previewStarted && foreground && (phase === 'fit' || phase === 'still')), async cancelled => {
        const path = await snapshot(camera.current);
        if (!path) return;
        let pose: FacePose | null = null;
        try {
            pose = await ocr!.readFacePose!(path);
        } finally {
            unlink(path);
        }
        if (cancelled()) return;
        const problem = fitProblem(pose);
        if (phase === 'fit') {
            setFit(problem);
            hits.current = problem ? 0 : hits.current + 1;
            if (hits.current >= 2) {
                hits.current = 0;
                stillPoses.current = [];
                previous.current = pose;
                setStillCount(0);
                setNoFacePhoto(false);
                setPhase('still');
            }
            return;
        }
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
        if (stillPoses.current.length >= STILL_FRAMES) await takeSelfie();
    }, 300);

    const pill = phase === 'preparing' ? 'IdentityFlow.selfie.preparing'
        : phase === 'fit' ? noFacePhoto ? 'IdentityFlow.selfie.noFacePhoto' : fit === 'closer' ? 'IdentityFlow.selfie.closer'
            : fit === 'farther' ? 'IdentityFlow.selfie.farther' : fit === 'center' ? 'IdentityFlow.selfie.center' : 'IdentityFlow.selfie.noFace'
            : phase === 'still' ? 'IdentityFlow.selfie.still' : null;
    // La cámara sigue montada mientras se procesa (solo se tapa): quitarla con una foto o captura en curso cierra la app.
    const showCamera = permission && device;
    const ring = 2 * Math.PI * (r + 5);
    const ringProgress = phase === 'still' ? stillCount / STILL_FRAMES : 0;
    const mask = `M0 0 H${width} V${height} H0 Z M${cx - r} ${cy} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z`;

    return <View style={[styles.fill, { backgroundColor: LIGHT }]} testID='identity-selfie'>
        {showCamera && <Camera ref={camera} device={device} style={StyleSheet.absoluteFill} isActive={foreground && phase !== 'done'} photo
            androidPreviewViewType='texture-view' onPreviewStarted={() => setPreviewStarted(true)} onPreviewStopped={() => setPreviewStarted(false)} />}
        {phase !== 'processing' && phase !== 'done' && <Svg pointerEvents='none' style={StyleSheet.absoluteFill} width={width} height={height}>
            <Path d={mask} fill={LIGHT} fillRule='evenodd' />
            {phase === 'preparing' && <Circle cx={cx} cy={cy} r={r} fill='rgba(70,66,64,1)' />}
            <Circle cx={cx} cy={cy} r={r + 5} stroke={phase === 'preparing' ? '#E4CFC2' : '#EBD5C8'} strokeWidth={5} fill='none'
                strokeDasharray={phase === 'preparing' ? '46 8' : undefined} />
            {ringProgress > 0 && <Circle cx={cx} cy={cy} r={r + 5} stroke={SMAYTA_ORANGE} strokeWidth={5} fill='none'
                strokeDasharray={`${ring * ringProgress} ${ring}`} transform={`rotate(-90 ${cx} ${cy})`} testID='identity-selfie-ring' />}
        </Svg>}
        {phase === 'preparing' && <View pointerEvents='none' style={[styles.faceIcon, { left: cx - r * 0.55, top: cy - r * 0.6 }]}>
            <FaceIcon size={r * 1.1} />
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

/** Icono de una cara de frente. */
function FaceIcon({ size }: { size: number }) {
    return <Svg width={size} height={size} viewBox='0 0 100 100'>
        <Path d='M50 12c18 0 27 13 27 33s-10 43-27 43-27-23-27-43 9-33 27-33z' stroke='#FFFFFF' strokeWidth={4} fill='none' />
        <Circle cx={39} cy={44} r={3.6} fill='#FFFFFF' />
        <Circle cx={61} cy={44} r={3.6} fill='#FFFFFF' />
        <Path d='M50 46v14' stroke='#FFFFFF' strokeWidth={4} strokeLinecap='round' />
        <Path d='M40 71q10 3 20 0' stroke='#FFFFFF' strokeWidth={4} fill='none' strokeLinecap='round' />
    </Svg>;
}

/* ───────────── Recorrido ───────────── */

type Stage = { kind: 'document'; side: DocumentSide } | { kind: 'selfieIntro' } | { kind: 'selfie' } | { kind: 'finishing' };

/** Zona de la firma en el anverso del TIE recortado (fracciones del ancho y del alto). */
const TIE_SIGNATURE = { left: 0.27, top: 0.66, width: 0.38, height: 0.27 };

/**
 * Identidad en tres pasos, como en el alta de Uber: anverso, reverso (si es
 * una tarjeta; el pasaporte no lo tiene) y selfie. El país y el tipo de
 * documento se detectan solos; `fallbackCountry` (el del conductor) solo se
 * usa para un pasaporte de otro país.
 */
export function IdentityGuidedCapture({ fallbackCountry, onClose, onDone }: {
    fallbackCountry?: string | null;
    onClose: () => void;
    onDone: (result: GuidedResult) => void;
}) {
    const [stage, setStage] = useState<Stage>({ kind: 'document', side: 'front' });
    const result = useRef<Partial<GuidedResult>>({ frontText: '', backText: '' });
    // Cerrado por la persona: lo que siga en marcha (recortes) ya no avisa ni envía nada.
    const closed = useRef(false);
    const selfieRef = useRef<IdentityCapture | null>(null);

    const close = () => {
        closed.current = true;
        for (const capture of [result.current.front, result.current.back, selfieRef.current]) unlink(capture?.photo.uri);
        onClose();
    };

    const finish = async (selfie: IdentityCapture) => {
        if (closed.current) return unlink(selfie.photo.uri);
        selfieRef.current = selfie;
        setStage({ kind: 'finishing' });
        const current = result.current;
        const ocr = reader();
        const front = current.front!;
        const frontPath = front.photo.uri.replace(/^file:\/\//, '');
        const detected = detectIdentity(current.frontText ?? '', current.backText ?? '', fallbackCountry);
        const mrz = bestMrz([current.backText, current.frontText]);
        const portraitPath = ocr?.cropPortrait ? await ocr.cropPortrait(frontPath).catch(() => null) : null;
        // La firma solo en el TIE recortado: su sitio en la tarjeta es fijo.
        const signaturePath = ocr?.cropRegion && detected?.document_type === 'nie' && front.cropped
            ? await ocr.cropRegion(frontPath, TIE_SIGNATURE.left, TIE_SIGNATURE.top, TIE_SIGNATURE.width, TIE_SIGNATURE.height).catch(() => null)
            : null;
        if (closed.current) {
            // Se cerró durante el recorte: se borran los temporales y no se envía nada.
            unlink(portraitPath ? `file://${portraitPath}` : undefined);
            unlink(signaturePath ? `file://${signaturePath}` : undefined);
            return;
        }
        onDone({
            front,
            back: current.back,
            selfie,
            frontText: current.frontText ?? '',
            backText: current.backText ?? '',
            mrz,
            detected,
            ...(portraitPath ? { portrait: { uri: `file://${portraitPath}`, name: 'portrait.jpg', type: 'image/jpeg' } } : {}),
            ...(signaturePath ? { signature: { uri: `file://${signaturePath}`, name: 'signature.jpg', type: 'image/jpeg' } } : {}),
        });
    };

    return <Modal animationType='slide' onRequestClose={close} statusBarTranslucent>
        {stage.kind === 'document' && <DocumentStep key={stage.side} kind='identity' side={stage.side} onClose={close}
            onCaptured={(capture, text) => {
                if (stage.side === 'front') {
                    result.current.front = capture;
                    result.current.frontText = text;
                    // El pasaporte no tiene reverso: su MRZ va en la misma página.
                    setStage(passportReadable(text) ? { kind: 'selfieIntro' } : { kind: 'document', side: 'back' });
                } else {
                    result.current.back = capture;
                    result.current.backText = text;
                    setStage({ kind: 'selfieIntro' });
                }
            }} />}
        {stage.kind === 'selfieIntro' && <SelfieIntro onClose={close} onStart={() => setStage({ kind: 'selfie' })} />}
        {stage.kind === 'selfie' && <SelfieStep onClose={close} onDone={capture => void finish(capture)} />}
        {stage.kind === 'finishing' && <View style={[styles.fill, styles.processing, { backgroundColor: LIGHT }]}>
            <ActivityIndicator color={SMAYTA_ORANGE} />
        </View>}
    </Modal>;
}

export type LicenseResult = { front: IdentityCapture; back: IdentityCapture; frontText: string; backText: string; detected: DetectedLicense };

/** Carné de conducir de España o Argelia por las dos caras; la caducidad se lee del anverso (4b) o de la MRZ. */
export function LicenseGuidedCapture({ onClose, onDone }: { onClose: () => void; onDone: (result: LicenseResult) => void }) {
    const [side, setSide] = useState<DocumentSide>('front');
    const front = useRef<{ capture: IdentityCapture; text: string } | null>(null);
    const close = () => {
        unlink(front.current?.capture.photo.uri);
        onClose();
    };
    return <Modal animationType='slide' onRequestClose={close} statusBarTranslucent>
        <DocumentStep key={side} kind='license' side={side} onClose={close} onCaptured={(capture, text) => {
            if (side === 'front') {
                front.current = { capture, text };
                setSide('back');
                return;
            }
            const first = front.current!;
            onDone({ front: first.capture, back: capture, frontText: first.text, backText: text, detected: detectLicense(first.text, text) });
        }} />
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
    shutter: { position: 'absolute', bottom: 56, alignSelf: 'center', width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#FFFFFF' },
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
