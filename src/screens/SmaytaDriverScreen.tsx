import React, { useCallback, useState } from 'react';
import { Alert, Image, Linking, Platform, Pressable, RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Button, Checkbox, Spinner, Text, XStack, YStack } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faCheck } from '@fortawesome/free-solid-svg-icons';
import { config } from '../utils';
import { translate, getLocale } from '../utils/localize';
import { toast } from '../utils/toast';
import { smayta, getSmaytaToken, type DocumentKind, type MiTransportista, type PhotoFile, type VehicleKind } from '../utils/smayta-api';
import { BigButton, Card, Chips, Field, pickPhoto, smaytaErrorMessage } from '../components/SmaytaUi';

import { saveDrivingLicensePdf, removeDrivingLicensePdf } from '../utils/driving-license-pdf';
import { LicenseGuidedCapture, type LicenseResult } from '../components/IdentityGuidedCapture';
import { pickPdf, removePickedPdf } from '../utils/pick-pdf';

const VEHICLES: VehicleKind[] = ['bicycle', 'scooter', 'motorbike', 'car', 'van', 'truck'];
const EXPIRES: Record<DocumentKind, boolean> = { alta_fiscal: false, driving_license: true, vehicle_insurance: true, goods_insurance: true, community_license: true };
const INTL_LOCALE = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };
const day = (iso: string) => new Intl.DateTimeFormat(INTL_LOCALE[getLocale()] ?? 'es-ES', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * «Hazte conductor» en la app: el alta con la cuenta de Smayta, los
 * documentos (según el vehículo), la verificación de identidad y los datos
 * de cobro. Smayta lo revisa y lo activa; después entra con su teléfono.
 */
const SmaytaDriverScreen = () => {
    const navigation = useNavigation();
    const [me, setMe] = useState<MiTransportista | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
        if (!getSmaytaToken()) {
            navigation.navigate('SmaytaAccount', { goal: 'signup' });
            return;
        }
        setLoading(true);
        try {
            setMe(await smayta.transportista());
            setLoaded(true);
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [navigation]);

    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    if (!loaded) {
        return (
            <YStack flex={1} alignItems='center' justifyContent='center'>
                <Spinner />
            </YStack>
        );
    }

    return (
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps='handled' refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
            <YStack p='$4' space='$4'>
                {me ? <DriverStatus me={me} onChange={setMe} /> : <SignUp onDone={setMe} />}
            </YStack>
        </ScrollView>
    );
};

export const SignUp = ({ onDone }: { onDone: (me: MiTransportista) => void }) => {
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const country: 'ES' | 'DZ' = String(config('DEFAULT_COUNTRY', '')).toUpperCase() === 'DZ' ? 'DZ' : 'ES';
    const [vehicle, setVehicle] = useState<VehicleKind | null>(null);
    const [plate, setPlate] = useState('');
    const [accept, setAccept] = useState(false);
    const [busy, setBusy] = useState(false);
    const ready = name.trim().length >= 2 && /^\+?[0-9 ]{6,20}$/.test(phone.trim()) && vehicle && accept;

    const submit = async () => {
        setBusy(true);
        try {
            onDone(
                await smayta.saveTransportista({
                    name: name.trim(),
                    phone: phone.trim(),
                    country,
                    vehicle_kind: vehicle!,
                    vehicle_plate: plate.trim() || null,
                    accept_conditions: true,
                })
            );
            toast.success(translate('Smayta.driver.signedUp'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <YStack space='$3'>
            <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                {translate('Smayta.driver.signupTitle')}
            </Text>
            <Card tone='info'>
                <Text color='$infoText' fontWeight='bold'>
                    {translate('Smayta.driver.needTitle')}
                </Text>
                {['needTax', 'needGoods', 'needVehicle', 'needBank', 'needIdentity'].map((k) => (
                    <Text key={k} color='$infoText'>
                        • {translate(`Smayta.driver.${k}`)}
                    </Text>
                ))}
            </Card>
            <Field label={translate('Smayta.driver.fullName')} value={name} onChangeText={setName} autoComplete='name' />
            <Field
                label={translate('Smayta.account.phone')}
                hint={translate('Smayta.driver.phoneHint')}
                value={phone}
                onChangeText={setPhone}
                keyboardType='phone-pad'
                placeholder={country === 'DZ' ? '+213 600 000 000' : '+34 600 000 000'}
            />
            <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>
                {translate('Smayta.driver.country')}
            </Text>
            <Text color='$textPrimary' testID='smayta-driver-country'>{translate('Smayta.driver.country' + country)}</Text>
            <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>
                {translate('Smayta.driver.vehicle')}
            </Text>
            <Chips options={VEHICLES.map((v) => ({ value: v, label: translate(`Smayta.vehicles.${v}`) }))} value={vehicle} onChange={setVehicle} />
            {vehicle && vehicle !== 'bicycle' && vehicle !== 'scooter' && (
                <Field label={translate('Smayta.driver.plate')} value={plate} onChangeText={setPlate} autoCapitalize='characters' />
            )}
            <XStack alignItems='center' space='$3'>
                <Checkbox size='$5' checked={accept} onCheckedChange={(v) => setAccept(v === true)}>
                    <Checkbox.Indicator>
                        <FontAwesomeIcon icon={faCheck} />
                    </Checkbox.Indicator>
                </Checkbox>
                <Text color='$textPrimary' flex={1} onPress={() => setAccept(!accept)}>
                    {translate('Smayta.driver.acceptConditions')}
                </Text>
            </XStack>
            <Button bg='transparent' onPress={() => Linking.openURL(config('TERMS_URL', ''))}>
                <Button.Text color='$textSecondary' textDecorationLine='underline'>
                    {translate('Smayta.driver.readConditions')}
                </Button.Text>
            </Button>
            <BigButton title={translate('Smayta.driver.signupButton')} onPress={submit} loading={busy} disabled={!ready} />
        </YStack>
    );
};

const DriverStatus = ({ me, onChange }: { me: MiTransportista; onChange: (me: MiTransportista) => void }) => {
    const navigation = useNavigation();
    const [uploading, setUploading] = useState<DocumentKind | null>(null);
    const [askDateFor, setAskDateFor] = useState<DocumentKind | null>(null);
    const [pendingPhoto, setPendingPhoto] = useState<PhotoFile | null>(null);
    const [licenseSides, setLicenseSides] = useState<{ front?: PhotoFile; back?: PhotoFile }>({});
    const [licenseGuided, setLicenseGuided] = useState(false);
    const [choosingSide, setChoosingSide] = useState(false);
    const [choosingPdf, setChoosingPdf] = useState(false);
    const [csv, setCsv] = useState('');
    const spanishTax = me.country?.toUpperCase() === 'ES';

    const upload = async (kind: DocumentKind, photo: PhotoFile, expiresAt: string | null) => {
        setUploading(kind);
        try {
            onChange(await smayta.uploadDocument(kind, photo, expiresAt, kind === 'alta_fiscal' && spanishTax ? csv.trim() || undefined : undefined));
            toast.success(translate('Smayta.driver.uploaded'));
            return true;
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setUploading(null);
        }
    };

    const startUpload = async (kind: DocumentKind, source: 'pdf' | 'photo') => {
        setChoosingPdf(true);
        let photo: PhotoFile | null;
        try {
            photo = source === 'pdf' ? await pickPdf(5) : await pickPhoto({ name: kind });
        } catch (error) {
            toast.error(translate(error instanceof Error && error.message === 'document_too_large' ? 'DocumentFiles.tooLarge' : 'DocumentFiles.openError'));
            return;
        } finally { setChoosingPdf(false); }
        if (!photo) return;
        if (EXPIRES[kind]) {
            // Los que caducan necesitan la fecha: se pide después de la foto.
            setPendingPhoto(photo);
            setAskDateFor(kind);
            return;
        }
        try { await upload(kind, photo, null); }
        finally { if (photo.type === 'application/pdf') await removePickedPdf(photo); }
    };

    const chooseLicenseSide = async (side: 'front' | 'back', source: 'camera' | 'gallery') => {
        if (choosingSide || uploading) return;
        setChoosingSide(true);
        try {
            const photo = await pickPhoto({ name: 'carne-' + side, source });
            if (photo) setLicenseSides(current => ({ ...current, [side]: photo }));
        } finally { setChoosingSide(false); }
    };

    const uploadLicense = async (expiresAt: string, sides = licenseSides) => {
        if (!sides.front || !sides.back) return;
        setUploading('driving_license');
        let file: PhotoFile | undefined;
        try {
            file = await saveDrivingLicensePdf(sides.front, sides.back);
            if (await upload('driving_license', file, expiresAt)) setLicenseSides({});
        } catch {
            toast.error(translate('LicensePhoto.pdfError'));
        } finally {
            if (file) await removeDrivingLicensePdf(file);
            setUploading(null);
        }
    };

    /** Carné por la captura guiada: con la caducidad leída (campo 4b o MRZ) se sube solo; si no, se pregunta la fecha. */
    const licenseDone = (result: LicenseResult) => {
        setLicenseGuided(false);
        const sides = { front: result.front.photo, back: result.back.photo };
        setLicenseSides(sides);
        if (result.detected.expires_at) void uploadLicense(result.detected.expires_at, sides);
        else setAskDateFor('driving_license');
    };

    const identityTone = me.identity === 'approved' ? 'success' : me.identity === 'pending' ? 'info' : 'warning';
    const statusText =
        me.status === 'active'
            ? translate(me.driver_app ? 'Smayta.account.driverActive' : 'Smayta.account.driverActiveNoApp')
            : me.status === 'suspended'
              ? translate('Smayta.account.driverSuspended')
              : translate('Smayta.driver.pendingReview');

    return (
        <YStack space='$4'>
            <Card tone={me.status === 'active' ? 'success' : 'warning'}>
                <Text color={me.status === 'active' ? '$successText' : '$warningText'} fontSize='$6' fontWeight='bold'>
                    {translate(`Smayta.driver.status.${me.status}`)}
                </Text>
                <Text color={me.status === 'active' ? '$successText' : '$warningText'}>{statusText}</Text>
            </Card>

            <YStack space='$2'>
                <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                    {translate('Smayta.driver.identityTitle')}
                </Text>
                <Card tone={identityTone}>
                    <Text color={`$${identityTone}Text`}>{translate(`Smayta.identity.state.${me.identity}`)}</Text>
                    {(me.identity === 'missing' || me.identity === 'rejected' || me.identity === 'expired') && (
                        <BigButton tone='info' title={translate('Smayta.identity.start')} onPress={() => navigation.navigate('SmaytaIdentity', { country: me.country })} />
                    )}
                </Card>
            </YStack>

            <YStack space='$2'>
                <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                    {translate('Smayta.driver.documentsTitle')}
                </Text>
                {me.required_documents.map((kind) => {
                    const doc = me.documents.find((d) => d.kind === kind && d.status !== 'replaced');
                    const missing = me.missing_documents.includes(kind);
                    const tone = !doc ? 'warning' : doc.status === 'approved' && !missing ? 'success' : doc.status === 'rejected' ? 'error' : 'info';
                    return (
                        <Card key={kind} tone={tone}>
                            <Text color={`$${tone}Text`} fontWeight='bold' fontSize='$5'>
                                {translate(`Smayta.documents.${kind}`)}
                            </Text>
                            <Text color={`$${tone}Text`} opacity={0.85} fontSize='$3'>
                                {translate(`Smayta.documents.${kind}Hint`)}
                            </Text>
                            <Text color={`$${tone}Text`}>
                                {!doc
                                    ? translate('Smayta.documents.notUploaded')
                                    : translate(`Smayta.documents.status.${doc.status}`) +
                                      (doc.expires_at ? ` · ${translate('Smayta.documents.expires', { date: day(doc.expires_at) })}` : '')}
                            </Text>
                            {!!doc?.review_note && <Text color={`$${tone}Text`}>{doc.review_note}</Text>}
                            {kind === 'driving_license' && (!doc || missing || doc.status === 'rejected') && <>
                                <BigButton title={translate('LicensePhoto.guided')} loading={uploading === kind} disabled={choosingSide || Boolean(uploading)}
                                    onPress={() => setLicenseGuided(true)} />
                                <Text color={`$${tone}Text`} opacity={0.85} fontSize='$3'>{translate('LicensePhoto.orManual')}</Text>
                                {(['front', 'back'] as const).map(side => <YStack key={side} gap='$2'>
                                    <Text color={`$${tone}Text`} fontWeight='bold'>{translate('LicensePhoto.' + side)}</Text>
                                    {licenseSides[side] && <Image source={{ uri: licenseSides[side].uri }} resizeMode='contain' style={{ width: '100%', height: 140 }} accessibilityLabel={translate('LicensePhoto.' + side)} />}
                                    <BigButton tone='info' title={translate('Smayta.photo.camera')} disabled={choosingSide || Boolean(uploading)} onPress={() => void chooseLicenseSide(side, 'camera')} />
                                    <BigButton tone='info' title={translate('Smayta.photo.gallery')} disabled={choosingSide || Boolean(uploading)} onPress={() => void chooseLicenseSide(side, 'gallery')} />
                                </YStack>)}
                                <BigButton title={translate('LicensePhoto.continue')} loading={uploading === kind} disabled={choosingSide || !licenseSides.front || !licenseSides.back} onPress={() => setAskDateFor(kind)} />
                            </>}
                            {(!doc || missing || doc.status === 'rejected') && <>
                                {kind === 'alta_fiscal' && spanishTax && <>
                                    <Text color={`$${tone}Text`}>{translate('DocumentFiles.taxOriginal')}</Text>
                                    <Field label={translate('DocumentFiles.taxCode')} value={csv} onChangeText={setCsv} autoCapitalize='characters' maxLength={16} />
                                </>}
                                <BigButton tone='info' title={translate('DocumentFiles.choosePdf')} disabled={choosingPdf || choosingSide || Boolean(askDateFor) || Boolean(uploading)} onPress={() => void startUpload(kind, 'pdf')} />
                            </>}
                            {kind !== 'driving_license' && !(spanishTax && kind === 'alta_fiscal') && (!doc || missing || doc.status === 'rejected') && (
                                <BigButton
                                    tone='info'
                                    title={translate(doc ? 'Smayta.documents.uploadAgain' : 'Smayta.documents.upload')}
                                    onPress={() => void startUpload(kind, 'photo')}
                                    disabled={choosingPdf || Boolean(uploading)}
                                    loading={uploading === kind}
                                />
                            )}
                        </Card>
                    );
                })}
                <Text color='$textSecondary' fontSize='$2'>
                    {translate('Smayta.documents.pdfHint')}
                </Text>
            </YStack>

            {askDateFor && (
                <Card tone='info'>
                    <Text color='$infoText' fontWeight='bold'>
                        {translate('Smayta.documents.askExpiry', { document: translate(`Smayta.documents.${askDateFor}`) })}
                    </Text>
                    <DateTimePicker
                        value={new Date(Date.now() + 365 * 24 * 3600 * 1000)}
                        minimumDate={new Date()}
                        mode='date'
                        display={Platform.OS === 'ios' ? 'inline' : 'default'}
                        onChange={(event, date) => {
                            const kind = askDateFor;
                            setAskDateFor(null);
                            const file = pendingPhoto;
                            setPendingPhoto(null);
                            if (event.type === 'dismissed' || !date || !kind) {
                                if (file?.type === 'application/pdf') void removePickedPdf(file);
                                return;
                            }
                            if (file) void upload(kind, file, ymd(date)).finally(() => file.type === 'application/pdf' ? removePickedPdf(file) : undefined);
                            else if (kind === 'driving_license') void uploadLicense(ymd(date));
                        }}
                    />
                </Card>
            )}

            {licenseGuided && <LicenseGuidedCapture onClose={() => setLicenseGuided(false)} onDone={licenseDone} />}

            <VehicleData me={me} onChange={onChange} />

            <PayoutData me={me} onChange={onChange} />
        </YStack>
    );
};

/** Su vehículo: tipo, matrícula y hasta 4 fotos (el cliente ve la primera con la matrícula). */
const MAX_VEHICLE_PHOTOS = 4;
const VehicleData = ({ me, onChange }: { me: MiTransportista; onChange: (me: MiTransportista) => void }) => {
    const [vehicle, setVehicle] = useState<VehicleKind | null>(me.vehicle_kind);
    const [plate, setPlate] = useState(me.vehicle_plate ?? '');
    const [busy, setBusy] = useState(false);
    const [adding, setAdding] = useState(false);
    const photos = me.vehicle_photos ?? [];
    const changed = vehicle !== me.vehicle_kind || plate.trim() !== (me.vehicle_plate ?? '');
    const needsPlate = vehicle && vehicle !== 'bicycle' && vehicle !== 'scooter';

    const save = async () => {
        setBusy(true);
        try {
            onChange(await smayta.saveTransportista({ ...(vehicle ? { vehicle_kind: vehicle } : {}), vehicle_plate: plate.trim().toUpperCase() || null }));
            toast.success(translate('Smayta.driver.saved'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    const add = async () => {
        const photo = await pickPhoto({ name: 'vehiculo' });
        if (!photo) return;
        setAdding(true);
        try {
            onChange(await smayta.addVehiclePhoto(photo));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setAdding(false);
        }
    };

    const remove = (id: string) =>
        Alert.alert(translate('Smayta.vehicle.removeTitle'), '', [
            { text: translate('common.cancel'), style: 'cancel' },
            {
                text: translate('Smayta.vehicle.remove'),
                style: 'destructive',
                onPress: async () => {
                    try {
                        onChange(await smayta.removeVehiclePhoto(id));
                    } catch (err) {
                        toast.error(smaytaErrorMessage(err));
                    }
                },
            },
        ]);

    return (
        <YStack space='$3'>
            <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                {translate('Smayta.vehicle.title')}
            </Text>
            <Text color='$textSecondary' fontSize='$3'>
                {translate('Smayta.vehicle.hint')}
            </Text>
            <Chips options={VEHICLES.map((v) => ({ value: v, label: translate(`Smayta.vehicles.${v}`) }))} value={vehicle} onChange={setVehicle} />
            {needsPlate && <Field label={translate('Smayta.driver.plate')} value={plate} onChangeText={setPlate} autoCapitalize='characters' />}
            {changed && <BigButton title={translate('Smayta.driver.save')} onPress={save} loading={busy} />}
            {vehicle !== me.vehicle_kind && (
                <Text color='$warningText' fontSize='$3'>
                    {translate('Smayta.vehicle.kindChangeHint')}
                </Text>
            )}
            <XStack flexWrap='wrap' gap='$2'>
                {photos.map((p, i) => (
                    <Pressable key={p.id} onLongPress={() => remove(p.id)} onPress={() => remove(p.id)}>
                        <YStack>
                            <Image source={{ uri: p.url }} style={{ width: 150, height: 110, borderRadius: 8 }} resizeMode='cover' />
                            {i === 0 && (
                                <Text color='$textSecondary' fontSize='$2'>
                                    {translate('Smayta.vehicle.mainPhoto')}
                                </Text>
                            )}
                        </YStack>
                    </Pressable>
                ))}
            </XStack>
            {photos.length < MAX_VEHICLE_PHOTOS && (
                <BigButton tone='info' title={translate(photos.length ? 'Smayta.vehicle.addMore' : 'Smayta.vehicle.add')} onPress={add} loading={adding} />
            )}
        </YStack>
    );
};

/** Datos de cobro: a quién paga Smayta cada mes (titular, NIF, dirección y cuenta). */
const PayoutData = ({ me, onChange }: { me: MiTransportista; onChange: (me: MiTransportista) => void }) => {
    const [legalName, setLegalName] = useState(me.legal_name ?? '');
    const [taxId, setTaxId] = useState(me.tax_id ?? '');
    const [address, setAddress] = useState(me.address_line ?? '');
    const [postalCode, setPostalCode] = useState(me.postal_code ?? '');
    const [city, setCity] = useState(me.city ?? '');
    const [province, setProvince] = useState(me.province ?? '');
    const [busy, setBusy] = useState(false);

    const navigation = useNavigation();

    const save = async () => {
        setBusy(true);
        try {
            onChange(
                await smayta.saveTransportista({
                    legal_name: legalName.trim() || null,
                    tax_id: taxId.trim() || null,
                    address_line: address.trim() || null,
                    postal_code: postalCode.trim() || null,
                    city: city.trim() || null,
                    province: province.trim() || null,
                })
            );
            toast.success(translate('Smayta.driver.saved'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <YStack space='$3'>
            <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                {translate('Smayta.driver.payoutTitle')}
            </Text>
            <Text color='$textSecondary' fontSize='$3'>
                {translate('Smayta.driver.payoutHint')}
            </Text>
            <Field label={translate('Smayta.driver.legalName')} value={legalName} onChangeText={setLegalName} />
            <Field label={translate('Smayta.driver.taxId')} value={taxId} onChangeText={setTaxId} autoCapitalize='characters' />
            <Field label={translate('Smayta.driver.address')} value={address} onChangeText={setAddress} />
            <XStack space='$2'>
                <YStack flex={1}>
                    <Field label={translate('Smayta.driver.postalCode')} value={postalCode} onChangeText={setPostalCode} keyboardType='number-pad' />
                </YStack>
                <YStack flex={2}>
                    <Field label={translate('Smayta.driver.city')} value={city} onChangeText={setCity} />
                </YStack>
            </XStack>
            <Field label={translate('Smayta.driver.province')} value={province} onChangeText={setProvince} />
            <BigButton title={translate('Smayta.driver.save')} onPress={save} loading={busy} />
            <Text color='$textSecondary' fontSize='$3'>
                {me.iban_hint ? translate('Smayta.driver.bankAccountsSaved', { last: me.iban_hint }) : translate('Smayta.driver.bankAccountsHint')}
            </Text>
            <BigButton title={translate('Smayta.driver.bankAccounts')} onPress={() => navigation.navigate('SmaytaBankAccounts')} />
        </YStack>
    );
};

export default SmaytaDriverScreen;
