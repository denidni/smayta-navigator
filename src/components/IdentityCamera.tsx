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

export type IdentityCapture = { photo: PhotoFile; assessment: PhotoAssessment; cropped?: boolean };
export type IdentitySide = 'front' | 'back' | 'selfie';

export const captureBorder = (assessment?: PhotoAssessment) => assessment === 'clear' ? '#16A34A' : '#DC2626';
const FACE_SHAPE = 'M50 3 C78 3 97 25 97 52 C97 77 77 97 50 97 C23 97 3 77 3 52 C3 25 22 3 50 3 Z';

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
    const [busy, setBusy] = useState(false);
    const [capture, setCapture] = useState<IdentityCapture>();
    const [previewStarted, setPreviewStarted] = useState(false);
    const [foreground, setForeground] = useState(true);
    const [readable, setReadable] = useState(false);
    const [manualRetake, setManualRetake] = useState(false);
    const [advanceCapture, setAdvanceCapture] = useState(false);
    const [pose, setPose] = useState<'right' | 'left' | 'center'>('right');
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

    const reader = Platform.OS === 'android' ? NativeModules.SmaytaIdentityOcr as {
        readSnapshot(path: string): Promise<string>;
        readFacePose?(path: string): Promise<number | null>;
        cropDocument?(path: string, passport: boolean): Promise<{ path: string; text: string } | null>;
    } | undefined : undefined;
    const tracksPose = selfie && Boolean(reader?.readFacePose);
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
                        const yaw = await reader.readFacePose!(path);
                        if (cancelled) return;
                        const aligned = yaw !== null && Number.isFinite(yaw) &&
                            (pose === 'right' ? yaw >= 17 : pose === 'left' ? yaw <= -17 : Math.abs(yaw) <= 10);
                        matches = aligned ? matches + 1 : 0;
                        if (pose === 'center') setReadable(matches >= 2);
                        else if (matches >= 2) setPose(pose === 'right' ? 'left' : 'center');
                    } else {
                        const text = await reader.readSnapshot(path);
                        if (!cancelled) setReadable(isDocumentPreviewReadable(text, side, passport));
                    }
                }
            } catch {
                matches = 0;
                if (!cancelled) setReadable(false);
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
    }, [reader, side, passport, previewStarted, foreground, permission, capture, failed, pose, tracksPose]);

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
        let original: string | undefined;
        try {
            const shot = await ref.current.takePhoto({ flash: 'off' });
            original = shot.path.replace(/^file:\/\//, '');
            const source = `file://${original}`;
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
                setCapture({ photo: { uri, name: `${side}.jpg`, type: 'image/jpeg' }, assessment, ...(cropped === undefined ? {} : { cropped }) });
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
    }, [initialized, manualRetake, passport, readable, reader, side, step, tracksPose]);

    const useCurrentPhoto = useCallback(() => {
        if (!capture || confirmedCapture.current) return;
        confirmedCapture.current = true;
        draftUri.current = undefined;
        onUse(capture);
    }, [capture, onUse]);

    useEffect(() => {
        if (!step || manualRetake || photoFailed || !readable || !previewStarted || !foreground || busy || capture || failed) return;
        const timer = setTimeout(() => void take(), 450);
        return () => clearTimeout(timer);
    }, [step, manualRetake, photoFailed, readable, previewStarted, foreground, busy, capture, failed, take]);

    useEffect(() => {
        if (!capture || !advanceCapture || !foreground) return;
        const timer = setTimeout(useCurrentPhoto, 850);
        return () => clearTimeout(timer);
    }, [capture, advanceCapture, foreground, useCurrentPhoto]);

    const frameWidth = selfie ? Math.min(width * 0.74, height * 0.43, 420) : Math.min(width * 0.88, height * 0.45, 490);
    const borderColor = captureBorder(capture?.assessment ?? (foreground && previewStarted && !failed && readable ? 'clear' : undefined));
    const usable = permission === true && device && !failed;
    return <Modal animationType={step ? 'none' : 'slide'} onRequestClose={() => { if (!taking.current) onClose(); }}>
        <YStack flex={1} bg='$background'>
            {step && <YStack padding='$4' backgroundColor='$background'>
                <Text color='$textSecondary'>{step.number} / {step.total}</Text>
                <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>{step.title}</Text>
                <View style={styles.progress} accessibilityRole='progressbar'
                    accessibilityValue={{ min: 0, max: step.total, now: step.number }}>
                    <View style={[styles.progressFill, { flex: step.number }]} />
                    {step.number < step.total && <View style={{ flex: step.total - step.number }} />}
                </View>
            </YStack>}
            <View style={styles.viewport}>
                {!capture && usable && <Camera ref={ref} device={device} style={StyleSheet.absoluteFill} isActive={foreground} photo
                        androidPreviewViewType='texture-view' onInitialized={() => setInitialized(true)} onPreviewStarted={() => setPreviewStarted(true)}
                        onPreviewStopped={() => { setPreviewStarted(false); setReadable(false); }} onError={() => setFailed(true)} />}
                {selfie ? <View pointerEvents='none'>
                    <Svg width={frameWidth} height={frameWidth / 0.72} viewBox='0 0 100 100' preserveAspectRatio='none'>
                        <Defs><ClipPath id='identityFace'><Path d={FACE_SHAPE} /></ClipPath></Defs>
                        {capture && <SvgImage href={{ uri: capture.photo.uri }} width='100%' height='100%'
                            preserveAspectRatio='xMidYMid slice' clipPath='url(#identityFace)' />}
                        <Path d={FACE_SHAPE} fill='none' stroke={borderColor} strokeWidth={4} vectorEffect='non-scaling-stroke' />
                    </Svg>
                </View> : <View pointerEvents='none' style={[styles.frame, { width: frameWidth,
                    aspectRatio: passport ? 1.42 : 1.59, borderRadius: 12, borderColor }]}>
                    {capture && <Image source={{ uri: capture.photo.uri }} resizeMode='contain' style={styles.capturedImage} />}
                </View>}
            </View>
            <YStack padding='$4' gap='$3'>
                <Text accessibilityLiveRegion='polite'>{translate(capture ? advanceCapture ? 'IdentityCapture.flow.captured' : `IdentityCapture.${capture.assessment}` :
                    permission === false ? 'IdentityCapture.permission.hint' :
                    failed || (permission && !device) ? 'IdentityCapture.cameraUnavailable' :
                    photoFailed ? 'IdentityCapture.photoFailed' :
                    foreground && previewStarted && readable ? (step && !manualRetake ? 'IdentityCapture.flow.hold' : selfie ? 'IdentityCapture.pose.ready' : 'IdentityCapture.readable') :
                    guide)}</Text>
                {capture?.cropped !== undefined && <Text>{translate(capture.cropped ? 'IdentityCapture.cropped' : 'IdentityCapture.cropUnavailable')}</Text>}
                <XStack gap='$2' flexWrap='wrap'>
                    <BigButton tone='info' title={translate('common.cancel')} disabled={busy} onPress={onClose} />
                    {capture ? <>
                        <BigButton tone='info' title={translate('Smayta.identity.retake')} onPress={() => {
                            void RNFS.unlink(capture.photo.uri.replace(/^file:\/\//, '')).catch(() => undefined);
                            draftUri.current = undefined;
                            setInitialized(false);
                            setPreviewStarted(false);
                            setReadable(false);
                            setManualRetake(true);
                            setAdvanceCapture(false);
                            setPose('right');
                            setCapture(undefined);
                        }} />
                        <BigButton title={translate(step ? 'IdentityCapture.flow.usePhoto' : 'CameraCapture.done')} onPress={useCurrentPhoto} />
                    </> : permission === false ? <>
                        <BigButton title={translate('IdentityCapture.permission.allow')} loading={requestingPermission} disabled={requestingPermission} onPress={() => void requestPermission()} />
                        <BigButton tone='info' title={translate('IdentityCapture.permission.settings')} disabled={requestingPermission} onPress={() => void Linking.openSettings().catch(() => undefined)} />
                    </> : failed ? <BigButton title={translate('IdentityCapture.retryCamera')} onPress={() => {
                        setInitialized(false);
                        setPreviewStarted(false);
                        setReadable(false);
                        setFailed(false);
                    }} /> : selfie && pose !== 'center' && !tracksPose ?
                        <BigButton title={translate('IdentityCapture.pose.next')} disabled={!usable || !initialized} onPress={() => setPose(pose === 'right' ? 'left' : 'center')} /> :
                        <BigButton title={translate('Smayta.photo.camera')} disabled={!usable || !initialized || busy || (tracksPose && !readable)} loading={busy} onPress={() => void take()} />}
                </XStack>
            </YStack>
        </YStack>
    </Modal>;
}

const styles = StyleSheet.create({
    viewport: { flex: 1, backgroundColor: '#111827', alignItems: 'center', justifyContent: 'center' },
    frame: { borderWidth: 4, overflow: 'hidden' },
    capturedImage: { width: '100%', height: '100%' },
    progress: { flexDirection: 'row', height: 4, marginTop: 8, borderRadius: 2, backgroundColor: '#DED5CC', overflow: 'hidden' },
    progressFill: { backgroundColor: '#C0571A' },
});
