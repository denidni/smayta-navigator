import React, { useCallback, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Checkbox, Text, XStack, YStack } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faCheck } from '@fortawesome/free-solid-svg-icons';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { getSmaytaSessionRevision, smayta, type IdentityView } from '../utils/smayta-api';
import { BigButton, Card, Chips, Field, smaytaErrorMessage } from '../components/SmaytaUi';
import { IdentityGuidedCapture, type GuidedResult } from '../components/IdentityGuidedCapture';
import { readNin } from '../utils/identity-documents';
import { readCan, readPermitClass } from '../utils/identity-result';

/** Documentos que acepta Smayta según el país del documento (docs/identidad.md del repo de Smayta). */
const DOCUMENT_TYPES: Record<string, string[]> = { ES: ['dni', 'nie', 'passport'], DZ: ['cni', 'passport'] };
/** Países en los que hay que dar el número de identificación nacional (NIN argelino, 18 cifras). */
const NIN_COUNTRIES = ['DZ'];
const ninValid = (nin: string) => /^\d{18}$/.test(nin) && !/^(\d)\1{17}$/.test(nin);

/**
 * Verificación de identidad con los pasos del alta de Uber: se acepta el uso
 * de las fotos, se fotografía el documento (el país y el tipo se detectan
 * solos) y una selfie, y se envía sola. La persona solo ve que está en
 * revisión; lo leído y las fotos los revisa Smayta en el panel. Solo si el
 * documento no se reconoce, o falta el NIN argelino, se pregunta.
 */
const SmaytaIdentityScreen = ({ route }) => {
    const navigation = useNavigation();
    const fallbackCountry: string = route?.params?.country === 'DZ' ? 'DZ' : 'ES';
    const [guided, setGuided] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [last, setLast] = useState<IdentityView['last']>(null);
    const [accepts, setAccepts] = useState<string[]>([]);
    const [result, setResult] = useState<GuidedResult | null>(null);
    // Solo cuando no se ha podido leer: lo elige o lo escribe la persona.
    const [country, setCountry] = useState(fallbackCountry);
    const [documentType, setDocumentType] = useState(DOCUMENT_TYPES[fallbackCountry][0]);
    const [nin, setNin] = useState('');
    const operation = useRef(false);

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

    const ninDigits = nin.replace(/[\s.\-_/]/g, '');

    const send = async (done: GuidedResult, sentCountry: string, type: string, sentNin: string | null) => {
        if (operation.current) return;
        operation.current = true;
        setBusy(true);
        try {
            const spanishCard = sentCountry === 'ES' && type !== 'passport';
            await smayta.submitIdentity({
                country: sentCountry, document_type: type, nin: NIN_COUNTRIES.includes(sentCountry) ? sentNin : null,
                front: done.front.photo, back: type !== 'passport' ? done.back?.photo ?? null : null, selfie: done.selfie.photo,
                ...(accepts.includes('capture') ? { capture: {
                    source: 'app' as const,
                    // Sin giros de cabeza ni inclinación (como en Uber): la cara y el documento los compara una persona.
                    liveness: 'skipped' as const,
                    directions: [],
                    tilt: 'skipped' as const,
                    card_access_number: spanishCard ? readCan(done.frontText) : null,
                    permit_class: type === 'nie' ? readPermitClass(done.frontText) : null,
                } } : {}),
                ...(done.portrait && accepts.includes('portrait') ? { portrait: done.portrait } : {}),
                ...(done.signature && accepts.includes('signature') ? { signature: done.signature } : {}),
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

    /** Fin de la captura: con el documento reconocido (y el NIN, si hace falta) se envía sin preguntar nada. */
    const guidedDone = (done: GuidedResult) => {
        setGuided(false);
        setResult(done);
        const detected = done.detected;
        const readNinValue = readNin(done.frontText);
        if (readNinValue) setNin(readNinValue);
        if (!detected) return;
        setCountry(detected.country);
        setDocumentType(detected.document_type);
        const needsBack = detected.document_type !== 'passport';
        if (needsBack && !done.back) return;
        if (NIN_COUNTRIES.includes(detected.country) && !(readNinValue && ninValid(readNinValue))) return;
        void send(done, detected.country, detected.document_type, readNinValue);
    };

    if (submitted) return <YStack p='$4' space='$3'>
        <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>{translate('IdentityCapture.flow.pending')}</Text>
        <Text color='$textSecondary'>{translate('IdentityCapture.flow.pendingHint')}</Text>
        <BigButton title={translate('CameraCapture.done')} onPress={() => navigation.goBack()} />
    </YStack>;

    // Tras la captura sin envío: falta saber qué documento es o el NIN.
    const types = DOCUMENT_TYPES[country] ?? ['passport', 'id_card'];
    const askNin = NIN_COUNTRIES.includes(country);
    const ninOk = !askNin || ninValid(ninDigits);
    const needsBackPhoto = documentType !== 'passport';
    const canSend = Boolean(result && ninOk && (!needsBackPhoto || result.back) && !busy);

    return (
        <ScrollView style={{ flex: 1 }}>
            <YStack p='$4' space='$3'>
                <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>{translate('Smayta.identity.title')}</Text>
                <Text color='$textSecondary'>{translate('Smayta.identity.intro')}</Text>

                {last?.status === 'rejected' && <Card tone='warning'>
                    <Text fontWeight='bold'>{translate('IdentityCapture.reviewTitle')}</Text>
                    <Text>{last.review_note || translate('IdentityCapture.reviewHint')}</Text>
                </Card>}

                <Card>
                    <Text color='$textPrimary' fontWeight='bold'>{translate('IdentityCapture.flow.title')}</Text>
                    <Text color='$textSecondary'>{translate('Smayta.identity.anyDocument')}</Text>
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
                    <BigButton
                        title={translate(result ? 'Smayta.identity.retake' : 'IdentityCapture.flow.start')}
                        tone={result ? 'info' : undefined}
                        disabled={busy || !consent}
                        loading={busy}
                        onPress={() => { setResult(null); setGuided(true); }}
                    />
                </Card>

                {result && !busy && <Card tone='info' testID='identity-ask'>
                    {!result.detected && <>
                        <Text color='$textPrimary' fontWeight='bold'>{translate('Smayta.identity.notRecognised')}</Text>
                        <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>{translate('Smayta.identity.country')}</Text>
                        <Chips
                            options={[
                                { value: 'ES', label: translate('Smayta.driver.countryES') },
                                { value: 'DZ', label: translate('Smayta.driver.countryDZ') },
                            ]}
                            value={country}
                            onChange={(c: string) => { setCountry(c); setDocumentType(DOCUMENT_TYPES[c][0]); }}
                        />
                        <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>{translate('Smayta.identity.documentType')}</Text>
                        <Chips options={types.map((t) => ({ value: t, label: translate(`Smayta.identity.types.${t}`) }))} value={documentType} onChange={setDocumentType} />
                    </>}
                    {needsBackPhoto && !result.back && <Text color='$textSecondary'>{translate('Smayta.identity.needBack')}</Text>}
                    {askNin && <Field
                        label={translate('Smayta.identity.nin')}
                        hint={translate(nin.length > 0 && !ninOk ? 'Smayta.identity.ninInvalid' : 'Smayta.identity.ninHint')}
                        value={nin}
                        onChangeText={setNin}
                        keyboardType='number-pad'
                        maxLength={24}
                        placeholder='000000000000000000'
                        autoCorrect={false}
                    />}
                    <BigButton title={translate('Smayta.identity.send')} disabled={!canSend}
                        onPress={() => void send(result, country, documentType, askNin ? ninDigits : null)} />
                </Card>}

                {guided && <IdentityGuidedCapture fallbackCountry={fallbackCountry}
                    onClose={() => setGuided(false)} onDone={guidedDone} />}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaIdentityScreen;
