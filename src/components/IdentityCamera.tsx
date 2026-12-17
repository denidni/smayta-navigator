import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Linking, Modal, NativeModules, PermissionsAndroid, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import RNFS from 'react-native-fs';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import Svg, { ClipPath, Defs, Image as SvgImage, Path } from 'react-native-svg';
import { Text, XStack, YStack } from 'tamagui';
import { resizePhoto } from '../utils';
import { assessIdentityPhoto, type PhotoAssessment } from '../utils/identity-photo-quality';
import { isDocumentPreviewReadable } from '../utils/identity-preview-reading';
import { translate } from '../utils/localize';
import type { PhotoFile } from '../utils/smayta-api';
import { BigButton } from './SmaytaUi';

export type IdentityCapture = { photo: PhotoFile; assessment: PhotoAssessment; cropped?: boolean; faceVerified?: boolean; documentRead?: boolean };
export type IdentitySide = 'front' | 'back' | 'selfie';

export const captureBorder = (assessment?: PhotoAssessment) => assessment === 'clear' ? '#16A34A' : '#DC2626';
function faceOutline(x: number, y: number, width: number, height: number) {
    const point = (a: number, b: number) => `${x + a * width} ${y + b * height}`;
    return `M${point(.5, .03)} C${point(.78, .03)} ${point(.97, .25)} ${point(.97, .52)} C${point(.97, .77)} ${point(.77, .97)} ${point(.5, .97)} C${point(.23, .97)} ${point(.03, .77)} ${point(.03, .52)} C${point(.03, .25)} ${point(.22, .03)} ${point(.5, .03)} Z`;
}
const FACE_SHAPE = faceOutline(0, 0, 100, 100);
const POSES = ['align', 'up', 'down', 'right', 'left', 'center'] as const;
const POSE_ARROW = { up: 0, right: 90, down: 180, left: 270 } as const;
type FaceAngles = { yaw: number; pitch: number; centered: boolean };

export function IdentityCamera({ side, passport, step, onClose, onUse }: {
    side: IdentitySide;
    passport: boolean;
    step?: { number: number; total: number; title: string };
    onClose: () => void;
    onUse: (capture: IdentityCapture) => void;
}) {
    const selfie = side === 'selfie';
    const device = useCameraDevice(selfie ? 'front' : 'back');
    const { width, height } = useWindowDimensions();
    const ref = useRef<Camera>(null);
    const taking = useRef(false);
    const active = useRef(false);
    const draftUri = useRef<string | undefined>(undefined);
    const confirmedCapture = useRef(false);
    const [permission, setPermission] = useState<boolean>();
    const [requestingPermission, setRequestingPermission] = useState(false);
    const [initialized, setInitialized] = useState(false);
    const [failed, setFailed] = useState(false);
    const [photoFailed, setPhotoFailed] = useState(false);
    const [facePhotoFailed, setFacePhotoFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [capture, setCapture] = useState<IdentityCapture>();
    const [previewStarted, setPreviewStarted] = useState(false);
    const [foreground, setForeground] = useState(true);
    const [readable, setReadable] = useState(false);
    const [manualRetake, setManualRetake] = useState(false);
    const [advanceCapture, setAdvanceCapture] = useState(false);
    const [needsHelp, setNeedsHelp] = useState(false);
    const [viewport, setViewport] = useState({ width: 0, height: 0 });
    const [poseIndex, setPoseIndex] = useState(0);
    const [faceVisible, setFaceVisible] = useState(false);
    const baseline = useRef<FaceAngles | null>(null);
    const reader = Platform.OS === 'android' ? NativeModules.SmaytaIdentityOcr as {
        readSnapshot(path: string): Promise<string>;
        readFacePose?(path: string): Promise<FaceAngles | null>;
        photoHasFace?(path: string): Promise<boolean>;
        cropDocument?(path: string, passport: boolean): Promise<{ path: string; text: string } | null>;
    } | undefined : undefined;
    const tracksPose = selfie && Boolean(reader?.readFacePose);
    const pose = POSES[poseIndex + (tracksPose ? 0 : 1)];
    const guide = selfie ? `IdentityCapture.pose.${pose}` : step && side === 'back'
        ? 'IdentityCapture.flow.flip' : 'IdentityCapture.documentGuide';

    useEffect(() => {
        active.current = true;
        const check = () => {
            setPermission(Camera.getCameraPermissionStatus() === 'granted');
        };
        check();
        const subscription = AppState.addEventListener('change', state => {
            setForeground(state === 'active');
            if (state === 'active') check();
        });
        return () => {
            active.current = false;
            subscription.remove();
            if (draftUri.current) void RNFS.unlink(draftUri.current.replace(/^file:\/\//, '')).catch(() => undefined);
        };
    }, []);

    useEffect(() => {
        if (!reader || (side === 'selfie' && !tracksPose) || !previewStarted || !foreground || !permission || capture || failed) return;
        let cancelled = false;
        let matches = 0;
        let timer: ReturnType<typeof setTimeout>;
        const scan = async () => {
            let path: string | undefined;
            try {
                if (!taking.current && ref.current) {
                    path = (await ref.current.takeSnapshot({ quality: 90 })).path;
                    if (side === 'selfie') {
                        const angles = await reader.readFacePose!(path);
                        if (cancelled) return;
                        setFaceVisible(angles !== null);
                        const yaw = angles ? angles.yaw - (baseline.current?.yaw ?? 0) : NaN;
                        const pitch = angles ? angles.pitch - (baseline.current?.pitch ?? 0) : NaN;
                        const aligned = pose === 'align' ? angles?.centered && Math.abs(yaw) <= 13 && Math.abs(pitch) <= 15
                            : pose === 'up' ? pitch >= 8 && Math.abs(yaw) < 18
                            : pose === 'down' ? pitch <= -8 && Math.abs(yaw) < 18
                            : pose === 'right' ? yaw >= 10 && Math.abs(pitch) < 28
                            : pose === 'left' ? yaw <= -10 && Math.abs(pitch) < 28
                            : angles?.centered && Math.abs(yaw) <= 10 && Math.abs(pitch) <= 10;
                        matches = aligned ? matches + 1 : 0;
                        if (pose === 'center') setReadable(matches >= 2);
                        else if (matches >= 2) {
                            if (pose === 'align') baseline.current = angles;
                            setPoseIndex(poseIndex + 1);
                        }
                    } else {
                        const text = await reader.readSnapshot(path);
                        if (!cancelled) setReadable(isDocumentPreviewReadable(text, side, passport));
                    }
                }
            } catch {
                matches = 0;
                if (!cancelled) {
                    if (side === 'selfie') setFaceVisible(false);
                    setReadable(false);
                }
            } finally {
                if (path) void RNFS.unlink(path).catch(() => undefined);
                if (!cancelled) timer = setTimeout(() => void scan(), tracksPose ? 300 : 700);
            }
        };
        timer = setTimeout(() => void scan(), 250);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [reader, side, passport, previewStarted, foreground, permission, capture, failed, pose, poseIndex, tracksPose]);

    const requestPermission = async () => {
        setRequestingPermission(true);
        try {
            const granted = Platform.OS === 'android'
                ? await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA) === PermissionsAndroid.RESULTS.GRANTED
                : await Camera.requestCameraPermission() === 'granted';
            if (active.current) setPermission(granted);
        } catch {
            if (active.current) setPermission(false);
        } finally {
            if (active.current) setRequestingPermission(false);
        }
    };

    const take = useCallback(async () => {
        if (!ref.current || !initialized || taking.current || (tracksPose && !readable)) return;
        taking.current = true;
        setBusy(true);
        setPhotoFailed(false);
        setFacePhotoFailed(false);
        let original: string | undefined;
        try {
            const shot = await ref.current.takePhoto({ flash: 'off' });
            original = shot.path.replace(/^file:\/\//, '');
            const source = `file://${original}`;
            let faceVerified: boolean | undefined;
            if (tracksPose) {
                faceVerified = await reader?.photoHasFace?.(original).catch(() => false);
                if (!faceVerified) {
                    await RNFS.unlink(original).catch(() => undefined);
                    if (active.current) {
                        setReadable(false);
                        setFacePhotoFailed(true);
                    }
                    return;
                }
            }
            let cropped: boolean | undefined;
            let cropPath: string | undefined;
            if (reader?.cropDocument && side !== 'selfie') {
                const candidate = await reader.cropDocument(original, passport).catch(() => null);
                cropped = Boolean(candidate && isDocumentPreviewReadable(candidate.text, side, passport));
                if (candidate) {
                    if (cropped) cropPath = candidate.path;
                    else void RNFS.unlink(candidate.path).catch(() => undefined);
                }
            }
            const uri = cropPath ? `file://${cropPath}` : await resizePhoto(source, 1800).catch(() => source);
            const path = uri.replace(/^file:\/\//, '');
            if (path !== original) await RNFS.unlink(original).catch(() => undefined);
            const assessment = await assessIdentityPhoto(uri);
            if (active.current) {
                draftUri.current = uri;
                confirmedCapture.current = false;
                setAdvanceCapture(Boolean(step && readable && assessment === 'clear' && cropped !== false && !manualRetake));
                setCapture({ photo: { uri, name: `${side}.jpg`, type: 'image/jpeg' }, assessment,
                    ...(cropped === undefined ? {} : { cropped }), ...(faceVerified === undefined ? {} : { faceVerified }),
                    ...(selfie ? {} : { documentRead: readable || cropped === true }) });
            } else {
                await RNFS.unlink(uri.replace(/^file:\/\//, '')).catch(() => undefined);
            }
        } catch {
            if (original) await RNFS.unlink(original).catch(() => undefined);
            if (active.current) setPhotoFailed(true);
        } finally {
            taking.current = false;
            if (active.current) setBusy(false);
        }
    }, [initialized, manualRetake, passport, readable, reader, selfie, side, step, tracksPose]);

    const useCurrentPhoto = useCallback(() => {
        if (!capture || confirmedCapture.current) return;
        confirmedCapture.current = true;
        draftUri.current = undefined;
        onUse(capture);
    }, [capture, onUse]);

    useEffect(() => {
        if (!step || manualRetake || photoFailed || facePhotoFailed || !readable || !previewStarted || !foreground || busy || capture || failed) return;
        const timer = setTimeout(() => void take(), 450);
        return () => clearTimeout(timer);
    }, [step, manualRetake, photoFailed, facePhotoFailed, readable, previewStarted, foreground, busy, capture, failed, take]);

    useEffect(() => {
        if (!capture || !advanceCapture || !foreground) return;
        const timer = setTimeout(useCurrentPhoto, 850);
        return () => clearTimeout(timer);
    }, [capture, advanceCapture, foreground, useCurrentPhoto]);

    useEffect(() => {
        setNeedsHelp(false);
        if ((!step && !tracksPose) || !reader || !previewStarted || !foreground || readable || capture || failed) return;
        const timer = setTimeout(() => setNeedsHelp(true), 12000);
        return () => clearTimeout(timer);
    }, [step, tracksPose, reader, previewStarted, foreground, readable, capture, failed, poseIndex]);

    const cameraWidth = viewport.width || width;
    const cameraHeight = viewport.height || height;
    const frameWidth = selfie ? Math.min(cameraWidth * 0.74, cameraHeight * 0.49, 420) : Math.min(cameraWidth * 0.88, cameraHeight * 0.78, 490);
    const faceHeight = frameWidth / 0.72;
    const frameHeight = selfie ? faceHeight : frameWidth / (passport ? 1.42 : 1.59);
    const x = (cameraWidth - frameWidth) / 2;
    const y = (cameraHeight - frameHeight) / 2;
    const r = 12;
    const right = x + frameWidth;
    const bottom = y + frameHeight;
    const documentOpening = `M${x+r} ${y} H${right-r} Q${right} ${y} ${right} ${y+r} V${bottom-r} Q${right} ${bottom} ${right-r} ${bottom} H${x+r} Q${x} ${bottom} ${x} ${bottom-r} V${y+r} Q${x} ${y} ${x+r} ${y} Z`;
    const frameMask = `M0 0 H${cameraWidth} V${cameraHeight} H0 Z ${selfie ? faceOutline(x, y, frameWidth, frameHeight) : documentOpening}`;
    const status = capture ? (selfie ? capture.faceVerified : capture.documentRead) ? capture.assessment : undefined
        : foreground && previewStarted && !failed && !facePhotoFailed && readable ? 'clear' : undefined;
    const borderColor = captureBorder(status);
    const usable = permission === true && device && !failed;
    const automatic = Boolean(step && reader && (!selfie || tracksPose) && !manualRetake);
    const hideActions = automatic && (capture ? advanceCapture : (!needsHelp || selfie) && !failed && !photoFailed && !facePhotoFailed && permission !== false && (!permission || Boolean(device)));
    const close = () => { if (!taking.current) onClose(); };
    const message = capture ? selfie && !capture.faceVerified ? 'IdentityCapture.pose.reviewOnly' : advanceCapture ? 'IdentityCapture.flow.captured' : `IdentityCapture.${capture.assessment}` :
        permission === false ? 'IdentityCapture.permission.hint' :
        failed || (permission && !device) ? 'IdentityCapture.cameraUnavailable' :
        facePhotoFailed ? 'IdentityCapture.pose.noFacePhoto' :
        photoFailed ? 'IdentityCapture.photoFailed' :
        foreground && previewStarted && readable ? (selfie ? 'IdentityCapture.pose.ready' : step && !manualRetake ? 'IdentityCapture.flow.hold' : 'IdentityCapture.readable') :
        needsHelp && (!selfie || !faceVisible) ? selfie ? 'IdentityCapture.pose.findFace' : 'IdentityCapture.flow.holdFailed' :
        tracksPose && !faceVisible ? 'IdentityCapture.pose.align' : guide;
    const showArrow = selfie && !capture && usable && pose !== 'center' && pose !== 'align' && !photoFailed && !facePhotoFailed && (!tracksPose || faceVisible);
    return <Modal animationType={step ? 'none' : 'slide'} onRequestClose={close}>
        <YStack flex={1} bg='#FFFFFF' onAccessibilityEscape={close}>
            {step && <YStack padding='$4' backgroundColor='#FFFFFF'>
                <XStack justifyContent='space-between' alignItems='center' gap='$2'>
                    <Text color='#241E19' fontSize='$6' fontWeight='bold' flex={1}>{step.title}</Text>
                    <Text accessibilityRole='button' accessibilityLabel={translate('common.cancel')} disabled={busy}
                        onPress={close} padding='$2' color='#241E19' fontSize='$7'>×</Text>
                </XStack>
                <View style={styles.progress} accessibilityRole='progressbar'
                    accessibilityValue={{ min: 0, max: step.total, now: step.number }}>
                    <View style={[styles.progressFill, { flex: step.number }]} />
                    {step.number < step.total && <View style={{ flex: step.total - step.number }} />}
                </View>
            </YStack>}
            <View style={styles.viewport} onLayout={({ nativeEvent: { layout } }) => {
                setViewport(current => current.width === layout.width && current.height === layout.height ? current : { width: layout.width, height: layout.height });
            }}>
                {!capture && usable && <Camera ref={ref} device={device} style={StyleSheet.absoluteFill} isActive={foreground} photo
                        androidPreviewViewType='texture-view' onInitialized={() => setInitialized(true)} onPreviewStarted={() => setPreviewStarted(true)}
                        onPreviewStopped={() => { setPreviewStarted(false); setReadable(false); }} onError={() => setFailed(true)} />}
                {!capture && usable && viewport.width > 0 && <View pointerEvents='none' style={StyleSheet.absoluteFill}>
                    <Svg width={cameraWidth} height={cameraHeight}>
                        <Path d={frameMask} fill='#FFFFFF' fillRule='evenodd' />
                    </Svg>
                </View>}
                {selfie ? <View pointerEvents='none'>
                    <Svg width={frameWidth} height={faceHeight} viewBox='0 0 100 100' preserveAspectRatio='none'>
                        <Defs><ClipPath id='identityFace'><Path d={FACE_SHAPE} /></ClipPath></Defs>
                        {capture && <SvgImage href={{ uri: capture.photo.uri }} width='100%' height='100%'
                            preserveAspectRatio='xMidYMid slice' clipPath='url(#identityFace)' />}
                        <Path d={FACE_SHAPE} fill='none' stroke={borderColor} strokeWidth={4} vectorEffect='non-scaling-stroke' />
                    </Svg>
                </View> : <View pointerEvents='none' style={[styles.frame, { width: frameWidth,
                    aspectRatio: passport ? 1.42 : 1.59, borderRadius: 12, borderColor }]}>
                    {capture && <Image source={{ uri: capture.photo.uri }} resizeMode='contain' style={styles.capturedImage} />}
                </View>}
                <View style={[styles.frameMessage, { top: bottom + 12 }]}>
                    {showArrow && <Svg width={20} height={20} viewBox='0 0 24 24' style={{ transform: [{ rotate: `${POSE_ARROW[pose]}deg` }] }}>
                        <Path d='M12 20V4m-6 6 6-6 6 6' fill='none' stroke='#C0571A' strokeWidth={2} strokeLinecap='round' strokeLinejoin='round' />
                    </Svg>}
                    <Text textAlign='center' color='#241E19' accessibilityLiveRegion='polite'>{translate(message)}</Text>
                    {selfie && tracksPose && !capture && usable && <View style={styles.poseProgress} accessibilityRole='progressbar'
                        accessibilityValue={{ min: 0, max: 4, now: Math.max(0, poseIndex - 1) }}>
                        {[1, 2, 3, 4].map(position => <View key={position} style={[styles.poseMark, {
                            backgroundColor: position < poseIndex ? '#16A34A' : position === poseIndex ? '#C0571A' : '#E5DAD1',
                        }]} />)}
                    </View>}
                    {capture?.cropped !== undefined && !hideActions && <Text textAlign='center' color='#241E19'>{translate(capture.cropped ? 'IdentityCapture.cropped' : 'IdentityCapture.cropUnavailable')}</Text>}
                </View>
            </View>
            {!hideActions && <YStack padding='$4' gap='$3' backgroundColor='#FFFFFF'>
                <XStack gap='$2' flexWrap='wrap'>
                    {!step && <BigButton tone='info' title={translate('common.cancel')} disabled={busy} onPress={close} />}
                    {capture ? <>
                        <BigButton tone='info' title={translate('Smayta.identity.retake')} onPress={() => {
                            void RNFS.unlink(capture.photo.uri.replace(/^file:\/\//, '')).catch(() => undefined);
                            draftUri.current = undefined;
                            setInitialized(false);
                            setPreviewStarted(false);
                            setReadable(false);
                            setManualRetake(!step);
                            setAdvanceCapture(false);
                            setPoseIndex(0);
                            setFaceVisible(false);
                            baseline.current = null;
                            setCapture(undefined);
                        }} />
                        <BigButton title={translate(step ? 'IdentityCapture.flow.usePhoto' : 'CameraCapture.done')} onPress={useCurrentPhoto} />
                    </> : permission === false ? <>
                        <BigButton title={translate('IdentityCapture.permission.allow')} loading={requestingPermission} disabled={requestingPermission} onPress={() => void requestPermission()} />
                        <BigButton tone='info' title={translate('IdentityCapture.permission.settings')} disabled={requestingPermission} onPress={() => void Linking.openSettings().catch(() => undefined)} />
                    </> : facePhotoFailed ? <BigButton title={translate('Smayta.identity.retake')} disabled={!readable}
                        onPress={() => void take()} /> : failed ? <BigButton title={translate('IdentityCapture.retryCamera')} onPress={() => {
                        setInitialized(false);
                        setPreviewStarted(false);
                        setReadable(false);
                        setFailed(false);
                    }} /> : selfie && pose !== 'center' && !tracksPose ?
                        <BigButton title={translate('IdentityCapture.pose.next')} disabled={!usable || !initialized} onPress={() => setPoseIndex(poseIndex + 1)} /> :
                        <BigButton title={translate('Smayta.photo.camera')} disabled={!usable || !initialized || busy || (tracksPose && !readable)} loading={busy} onPress={() => void take()} />}
                </XStack>
            </YStack>}
        </YStack>
    </Modal>;
}

const styles = StyleSheet.create({
    viewport: { flex: 1, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    frameMessage: { position: 'absolute', left: 16, right: 16, alignItems: 'center', gap: 4, paddingHorizontal: 8, backgroundColor: '#FFFFFF' },
    frame: { borderWidth: 4, overflow: 'hidden' },
    capturedImage: { width: '100%', height: '100%' },
    progress: { flexDirection: 'row', height: 4, marginTop: 8, borderRadius: 2, backgroundColor: '#DED5CC', overflow: 'hidden' },
    progressFill: { backgroundColor: '#C0571A' },
    poseProgress: { flexDirection: 'row', gap: 6 },
    poseMark: { width: 18, height: 4, borderRadius: 2 },
});
