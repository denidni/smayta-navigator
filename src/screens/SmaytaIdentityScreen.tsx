import React, { useCallback, useRef, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Checkbox, Text, XStack, YStack } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faCheck } from '@fortawesome/free-solid-svg-icons';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { getSmaytaSessionRevision, smayta, type IdentityView } from '../utils/smayta-api';
import { BigButton, Card, Chips, Field, pickPhoto, smaytaErrorMessage } from '../components/SmaytaUi';
import { assessIdentityPhoto } from '../utils/identity-photo-quality';
import { IdentityCamera, captureBorder, type IdentityCapture, type IdentitySide } from '../components/IdentityCamera';
import { IdentityGuidedCapture, type GuidedResult } from '../components/IdentityGuidedCapture';
import { documentTypeFromMrz, readCan, readPermitClass } from '../utils/identity-result';

/** Documentos que acepta Smayta según el país del documento (docs/identidad.md del repo de Smayta). */
const DOCUMENT_TYPES: Record<string, string[]> = { ES: ['dni', 'nie', 'passport'], DZ: ['cni', 'passport'] };
/** Países en los que hay que escribir el número de identificación nacional (NIN argelino, 18 cifras). */
const NIN_COUNTRIES = ['DZ'];

/**
 * Verificación de identidad: foto del documento (por las dos caras, salvo el
 * pasaporte) y un selfie. Una persona de Smayta la revisa; las fotos van
 * cifradas y se borran en los plazos de docs/identidad.md.
 */
const SmaytaIdentityScreen = ({ route }) => {
    const navigation = useNavigation();
    const [country, setCountry] = useState<string>(route?.params?.country === 'DZ' ? 'DZ' : 'ES');
    const types = DOCUMENT_TYPES[country];
    const [documentType, setDocumentType] = useState<string>(types[0]);
    const [photos, setPhotos] = useState<Partial<Record<IdentitySide, IdentityCapture>>>({});
    const [picking, setPicking] = useState<IdentitySide | null>(null);
    const [cameraSide, setCameraSide] = useState<IdentitySide | null>(null);
    const [guided, setGuided] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const scroll = useRef<ScrollView>(null);
    const operation = useRef(false);
    const { front, back, selfie } = photos;
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [nin, setNin] = useState('');
    const [last, setLast] = useState<IdentityView['last']>(null);
    const [accepts, setAccepts] = useState<string[]>([]);
    const [result, setResult] = useState<GuidedResult | null>(null);
    useFocusEffect(useCallback(() => {
        let open = true;
        const revision = getSmaytaSessionRevision();
        void smayta.identity().then(view => {
            if (open && revision === getSmaytaSessionRevision()) {
                setLast(view.last);
                setAccepts(view.accepts ?? []);
            }
        }).catch(() => undefined);
        return () => { open = false; };
    }, []));
    const needsBack = documentType !== 'passport';
    const askNin = NIN_COUNTRIES.includes(country);
    const ninDigits = nin.replace(/[\s.\-_/]/g, '');
    const ninOk = !askNin || (/^\d{18}$/.test(ninDigits) && !/^(\d)\1{17}$/.test(ninDigits));
    const ready = front && (!needsBack || back) && selfie && consent && ninOk && !picking && !cameraSide;
    const sides: IdentitySide[] = needsBack ? ['front', 'back', 'selfie'] : ['front', 'selfie'];
    const nextSide = sides.find(side => !photos[side]);
    const sideLabel = (side: IdentitySide) => translate(side === 'front'
        ? needsBack ? 'Smayta.identity.front' : 'Smayta.identity.passportPage'
        : side === 'back' ? 'Smayta.identity.back' : 'Smayta.identity.selfie');

    const closeCamera = () => {
        setGuided(false);
        setCameraSide(null);
    };

    const useCapture = (side: IdentitySide, capture: IdentityCapture) => {
        const updated = { ...photos, [side]: capture };
        setPhotos(updated);
        const next = guided ? sides.find(value => !updated[value]) : undefined;
        if (next) setCameraSide(next);
        else {
            closeCamera();
            if (guided) requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
        }
    };

    const pickSide = async (side: IdentitySide) => {
        if (operation.current) return;
        operation.current = true;
        setPicking(side);
        try {
            const photo = await pickPhoto({ name: side, source: 'gallery' });
            if (!photo) return;
            const assessment = await assessIdentityPhoto(photo.uri);
            setPhotos(current => ({ ...current, [side]: { photo, assessment } }));
        } finally {
            setPicking(null);
            operation.current = false;
        }
    };

    const changeDocument = (type: string) => {
        if (operation.current || type === documentType) return;
        setDocumentType(type);
        setPhotos(current => ({ selfie: current.selfie }));
        setResult(null);
    };

    const changeCountry = (c: string) => {
        if (operation.current || c === country) return;
        setCountry(c);
        setDocumentType(DOCUMENT_TYPES[c][0]);
        setPhotos(current => ({ selfie: current.selfie }));
        setResult(null);
        setNin('');
    };

    /**
     * Fin de la captura guiada: se envía sin enseñar los resultados (los ve Smayta
     * en el panel) y la persona ve que está en revisión. El consentimiento se da
     * antes de empezar la captura.
     */
    const guidedDone = (done: GuidedResult) => {
        setGuided(false);
        // Si la MRZ dice otro tipo del mismo país (TIE con «DNI» marcado), se corrige para el envío.
        const read = documentTypeFromMrz(done.mrz);
        const type = read && DOCUMENT_TYPES[country].includes(read) ? read : documentType;
        if (type !== documentType) setDocumentType(type);
        const captured = { front: done.front, ...(done.back ? { back: done.back } : {}), selfie: done.selfie };
        setPhotos(captured);
        setResult(done);
        void send(captured, done, type);
    };

    const submit = () => {
        if (!ready) return;
        void send(photos, result, documentType);
    };

    const send = async (sent: Partial<Record<IdentitySide, IdentityCapture>>, guidedResult: GuidedResult | null, type: string) => {
        const { front, back, selfie } = sent;
        const withBack = type !== 'passport';
        if (!front || !selfie || (withBack && !back) || !consent || !ninOk || operation.current) return;
        operation.current = true;
        setBusy(true);
        try {
            // Lo que ha comprobado la app, solo si las fotos son las de la captura guiada y el servidor lo acepta.
            const report = guidedResult && guidedResult.front === front && guidedResult.selfie === selfie ? guidedResult : null;
            const spanishCard = country === 'ES' && type !== 'passport';
            await smayta.submitIdentity({
                country, document_type: type, nin: askNin ? ninDigits : null, front: front.photo, back: withBack ? back?.photo ?? null : null, selfie: selfie.photo,
                ...(report && accepts.includes('capture') ? { capture: {
                    source: 'app' as const,
                    liveness: report.liveness.passed ? 'passed' as const : 'failed' as const,
                    directions: report.liveness.directions,
                    tilt: report.tilt,
                    card_access_number: spanishCard ? readCan(report.frontText) : null,
                    permit_class: type === 'nie' ? readPermitClass(report.frontText) : null,
                } } : {}),
                ...(report?.portrait && accepts.includes('portrait') ? { portrait: report.portrait } : {}),
                ...(report?.signature && accepts.includes('signature') ? { signature: report.signature } : {}),
            });
            toast.success(translate('Smayta.identity.sent'));
            setSubmitted(true);
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            operation.current = false;
            setBusy(false);
        }
    };

    if (submitted) return <YStack p='$4' space='$3'>
        <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>{translate('IdentityCapture.flow.pending')}</Text>
        <Text color='$textSecondary'>{translate('IdentityCapture.flow.pendingHint')}</Text>
        <BigButton title={translate('CameraCapture.done')} onPress={() => navigation.goBack()} />
    </YStack>;

    const renderPhotoStep = (side: IdentitySide, label: string) => {
        const capture = photos[side];
        const face = side === 'selfie';
        return <Card>
            <Text color='$textPrimary' fontWeight='bold'>{label}</Text>
            <Text color='$textSecondary'>{translate(side === 'selfie' ? 'IdentityCapture.selfieGuide' : 'IdentityCapture.documentGuide')}</Text>
            {capture && <>
                <View style={{ alignSelf: 'center', width: face ? 180 : '100%', height: 180, borderWidth: 3, borderRadius: face ? 90 : 12, borderColor: captureBorder((face ? capture.faceVerified : capture.documentRead) ? capture.assessment : undefined), overflow: 'hidden' }}>
                    <Image accessibilityLabel={label} source={{ uri: capture.photo.uri }} style={{ width: '100%', height: '100%' }} resizeMode={face ? 'cover' : 'contain'} />
                </View>
                <Text accessibilityLiveRegion='polite'>{translate(face && !capture.faceVerified ? 'IdentityCapture.pose.reviewOnly' : 'IdentityCapture.' + capture.assessment)}</Text>
            </>}
            <BigButton tone='info' title={translate(capture ? 'Smayta.identity.retake' : 'Smayta.photo.camera')} disabled={busy || Boolean(picking)} onPress={() => setCameraSide(side)} />
            {!face && <BigButton tone='info' title={translate('Smayta.photo.gallery')} loading={picking === side} disabled={busy || Boolean(picking)} onPress={() => void pickSide(side)} />}
        </Card>;
    };

    return (
        <ScrollView ref={scroll} style={{ flex: 1 }}>
            <YStack p='$4' space='$3'>
                <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                    {translate('Smayta.identity.title')}
                </Text>
                <Text color='$textSecondary'>{translate('Smayta.identity.intro')}</Text>

                {last?.status === 'rejected' && <Card tone='warning'>
                    <Text fontWeight='bold'>{translate('IdentityCapture.reviewTitle')}</Text>
                    <Text>{last.review_note || translate('IdentityCapture.reviewHint')}</Text>
                </Card>}
                <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>
                    {translate('Smayta.identity.country')}
                </Text>
                <Chips
                    options={[
                        { value: 'ES', label: translate('Smayta.driver.countryES') },
                        { value: 'DZ', label: translate('Smayta.driver.countryDZ') },
                    ]}
                    value={country}
                    onChange={changeCountry}
                />
                <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>
                    {translate('Smayta.identity.documentType')}
                </Text>
                <Chips options={types.map((t) => ({ value: t, label: translate(`Smayta.identity.types.${t}`) }))} value={documentType} onChange={changeDocument} />

                {askNin && (
                    <Field
                        label={translate('Smayta.identity.nin')}
                        hint={translate(nin.length > 0 && !ninOk ? 'Smayta.identity.ninInvalid' : 'Smayta.identity.ninHint')}
                        value={nin}
                        onChangeText={setNin}
                        keyboardType='number-pad'
                        maxLength={24}
                        placeholder='000000000000000000'
                        autoCorrect={false}
                    />
                )}

                <Card>
                    <Text color='$textPrimary' fontWeight='bold'>{translate('IdentityCapture.flow.title')}</Text>
                    <Text color='$textSecondary'>{translate(needsBack ? 'IdentityCapture.flow.card' : 'IdentityCapture.flow.passport')}</Text>
                    <XStack alignItems='center' space='$3'>
                        <Checkbox size='$5' checked={consent} onCheckedChange={(v) => setConsent(v === true)} testID='identity-consent'>
                            <Checkbox.Indicator>
                                <FontAwesomeIcon icon={faCheck} />
                            </Checkbox.Indicator>
                        </Checkbox>
                        <Text color='$textPrimary' flex={1} onPress={() => setConsent(!consent)}>
                            {translate('Smayta.identity.consent')}
                        </Text>
                    </XStack>
                    {nextSide && <BigButton
                        title={translate(sides.some(side => photos[side]) ? 'IdentityCapture.flow.resume' : 'IdentityCapture.flow.start')}
                        disabled={busy || Boolean(picking) || !consent || !ninOk}
                        onPress={() => setGuided(true)}
                    />}
                    {busy && <Text color='$textSecondary'>{translate('IdentityFlow.selfie.processing')}</Text>}
                </Card>
                {sides.map(side => <React.Fragment key={side}>{renderPhotoStep(side, sideLabel(side))}</React.Fragment>)}

                <BigButton title={translate('Smayta.identity.send')} onPress={submit} loading={busy} disabled={!ready} />
                {cameraSide && <IdentityCamera key={cameraSide} side={cameraSide} passport={!needsBack}
                    onClose={closeCamera} onUse={capture => useCapture(cameraSide, capture)} />}
                {guided && <IdentityGuidedCapture passport={!needsBack} documentType={documentType}
                    onClose={() => setGuided(false)} onDone={guidedDone} />}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaIdentityScreen;
