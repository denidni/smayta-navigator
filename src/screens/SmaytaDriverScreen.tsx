import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Linking, Platform, Pressable, RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Button, Spinner, Text, XStack, YStack } from 'tamagui';
import { config } from '../utils';
import { translate, getLocale } from '../utils/localize';
import { toast } from '../utils/toast';
import { driverVerificationCode } from '../utils/driver-access';
import { smayta, smaytaWebCountry, getSmaytaToken, type DocumentKind, type Fleet, type MiTransportista, type PhotoFile, type VehicleKind } from '../utils/smayta-api';
import { BigButton, Card, Chips, Field, pickPhoto, smaytaErrorMessage } from '../components/SmaytaUi';

import { saveDrivingLicensePdf, removeDrivingLicensePdf } from '../utils/driving-license-pdf';
import { LicenseGuidedCapture, type LicenseResult } from '../components/IdentityGuidedCapture';
import { pickPdf, removePickedPdf } from '../utils/pick-pdf';
import { hasPlate, profilesFor, vehiclesFor } from '../utils/work-profiles';

const VEHICLES: VehicleKind[] = ['bicycle', 'scooter', 'motorbike', 'car', 'van', 'truck'];
const EXPIRES: Record<DocumentKind, boolean> = { alta_fiscal: false, driving_license: true, vehicle_insurance: true, goods_insurance: true, community_license: true, driver_card: true, transport_license: true, social_security: false };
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

type SignUpStep = 'city' | 'profile' | 'vehicle' | 'terms';

/** El número completo con su prefijo (sin prefijo, el del país de la app; sin el 0 nacional). */
const fullPhone = (raw: string | null | undefined) => {
    let n = String(raw ?? '').replace(/[\s().\-/]/g, '');
    if (n.startsWith('00')) n = '+' + n.slice(2);
    if (!n.startsWith('+')) {
        // Con el prefijo del país escrito sin «+» ni «00» (como el servidor): se reconoce, no se repite.
        const codes = smaytaWebCountry() === 'dz' ? ['213', '34'] : ['34', '213'];
        const written = codes.find((c) => n.startsWith(c) && n.length > c.length + 8);
        n = written ? '+' + n : '+' + codes[0] + n.replace(/^0/, '');
    }
    return /^\+[1-9]\d{7,14}$/.test(n) ? n : null;
};

/** Mismo teléfono: el número completo, con su prefijo (como el servidor). */
export const samePhone = (a: string | null | undefined, b: string | null | undefined) => {
    const na = fullPhone(a);
    return na !== null && na === fullPhone(b);
};

/**
 * Confirmar el teléfono con un código (WhatsApp o SMS) antes de seguir con el
 * alta: con él entra en la app del conductor. Si el servidor no tiene los
 * códigos en marcha, no se pide.
 */
export const PhoneConfirm = ({ phone, onState }: { phone: string; onState: (confirmed: boolean) => void }) => {
    // null: aún no se sabe. Si la consulta falla no se da por buena: se puede reintentar.
    const [account, setAccount] = useState<{ activo: boolean; telefono: string | null; confirmado: boolean } | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [sentTo, setSentTo] = useState<string | null>(null);
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const confirmed = !!account && (!account.activo || (account.confirmado && samePhone(phone, account.telefono)));

    useEffect(() => {
        let alive = true;
        setFailed(false);
        smayta
            .accountContacts()
            .then((a) => alive && setAccount(a))
            .catch(() => alive && setFailed(true));
        return () => {
            alive = false;
        };
    }, [attempt]);

    useEffect(() => {
        onState(confirmed);
    }, [confirmed, onState]);

    if (failed && !account) {
        return (
            <YStack space='$2' testID='signup-phone-error'>
                <Text color='$error'>{translate('AccountContacts.error')}</Text>
                <BigButton tone='info' title={translate('Smayta.signup.phoneRetry')} onPress={() => setAttempt((n) => n + 1)} testID='signup-phone-retry' />
            </YStack>
        );
    }
    if (!account || !account.activo || confirmed) {
        return confirmed && account?.activo ? (
            <Text color='$success' testID='signup-phone-confirmed'>
                {translate('Smayta.signup.phoneConfirmed')}
            </Text>
        ) : null;
    }
    const code = driverVerificationCode(value);
    const send = async () => {
        setBusy(true);
        try {
            await smayta.sendContactCode({ telefono: phone.trim(), pais: smaytaWebCountry() });
            setSentTo(phone.trim());
            setValue('');
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };
    const confirm = async () => {
        if (!code || !sentTo) return;
        setBusy(true);
        try {
            const result = await smayta.confirmContact({ telefono: sentTo, pais: smaytaWebCountry() }, code);
            if (!result.confirmado) throw new Error('contact_not_confirmed');
            setAccount(await smayta.accountContacts());
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };
    const waiting = sentTo !== null && samePhone(sentTo, phone);
    return (
        <YStack space='$2' testID='signup-phone-confirm'>
            <Text color='$textSecondary'>{translate('Smayta.signup.phoneConfirmHint')}</Text>
            {waiting && (
                <Field label={translate('AccountContacts.code')} value={value} onChangeText={setValue} keyboardType='number-pad' autoComplete='sms-otp' maxLength={6} testID='signup-phone-code' />
            )}
            {waiting ? (
                <BigButton title={translate('AccountContacts.confirm')} onPress={confirm} loading={busy} disabled={!code} testID='signup-phone-check' />
            ) : null}
            <BigButton
                tone={waiting ? 'info' : 'primary'}
                title={translate(waiting ? 'Smayta.signup.phoneResend' : 'AccountContacts.send')}
                onPress={send}
                loading={busy && !waiting}
                disabled={busy || !/^\+?[0-9 ]{6,20}$/.test(phone.trim())}
                testID='signup-phone-send'
            />
        </YStack>
    );
};

/**
 * Alta en pasos, como la de las apps de VTC y reparto (Halim, 18-12-2026):
 * dónde quiere trabajar, cómo (perfiles de `work-profiles.ts`, según el país
 * del servidor), con qué vehículo si el perfil admite varios, y las
 * condiciones. Al aceptarlas se da de alta; los documentos van después, en la
 * lista de pasos.
 */
export const SignUp = ({ onDone }: { onDone: (me: MiTransportista) => void }) => {
    const country: 'ES' | 'DZ' = String(config('DEFAULT_COUNTRY', '')).toUpperCase() === 'DZ' ? 'DZ' : 'ES';
    const [step, setStep] = useState<SignUpStep>('city');
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [city, setCity] = useState('');
    const [profile, setProfile] = useState<string | null>(null);
    const [vehicle, setVehicle] = useState<VehicleKind | null>(null);
    const [plate, setPlate] = useState('');
    const [busy, setBusy] = useState(false);
    const [phoneOk, setPhoneOk] = useState(false);
    const vehicles = vehiclesFor(country, profile);
    const chosenVehicle = vehicles.length === 1 ? vehicles[0] : vehicle && vehicles.includes(vehicle) ? vehicle : null;

    // Nombre y teléfono de su cuenta de Smayta, para no escribirlos otra vez.
    useEffect(() => {
        let alive = true;
        smayta
            .me()
            .then((account) => {
                if (!alive) return;
                setName((v) => v || [account.first_name, account.last_name].filter(Boolean).join(' '));
                setPhone((v) => v || account.phone || '');
            })
            .catch(() => undefined);
        return () => {
            alive = false;
        };
    }, []);

    const cityReady = name.trim().length >= 2 && /^\+?[0-9 ]{6,20}$/.test(phone.trim()) && city.trim().length >= 2;

    const chooseProfile = (key: string) => {
        setProfile(key);
        setVehicle(null);
    };

    const submit = async () => {
        if (!profile || !chosenVehicle) return;
        setBusy(true);
        try {
            onDone(
                await smayta.saveTransportista({
                    name: name.trim(),
                    phone: phone.trim(),
                    country,
                    city: city.trim(),
                    work_profile: profile,
                    vehicle_kind: chosenVehicle,
                    vehicle_plate: hasPlate(chosenVehicle) ? plate.trim() || null : null,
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

    const back = (to: SignUpStep) => (
        <Button bg='transparent' onPress={() => setStep(to)} testID='signup-back'>
            <Button.Text color='$textSecondary'>{translate('Smayta.signup.back')}</Button.Text>
        </Button>
    );

    if (step === 'city') {
        return (
            <YStack space='$3'>
                <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                    {translate('Smayta.signup.cityTitle')}
                </Text>
                <Text color='$textSecondary'>{translate('Smayta.signup.cityHint')}</Text>
                <Text color='$textPrimary' testID='smayta-driver-country'>
                    {translate('Smayta.driver.country' + country)}
                </Text>
                <Field label={translate('Smayta.signup.city')} value={city} onChangeText={setCity} autoComplete='postal-address-locality' testID='signup-city' />
                <Field label={translate('Smayta.driver.fullName')} value={name} onChangeText={setName} autoComplete='name' />
                <Field
                    label={translate('Smayta.account.phone')}
                    hint={translate('Smayta.driver.phoneHint')}
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType='phone-pad'
                    placeholder={country === 'DZ' ? '+213 600 000 000' : '+34 600 000 000'}
                />
                <PhoneConfirm phone={phone} onState={setPhoneOk} />
                <BigButton title={translate('Smayta.signup.next')} onPress={() => setStep('profile')} disabled={!cityReady || !phoneOk} testID='signup-next' />
            </YStack>
        );
    }

    if (step === 'profile') {
        return (
            <YStack space='$3'>
                <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                    {translate('Smayta.signup.profileTitle')}
                </Text>
                {profilesFor(country).map((key) => {
                    const on = key === profile;
                    return (
                        <Pressable key={key} onPress={() => chooseProfile(key)} accessibilityRole='radio' accessibilityState={{ checked: on }} testID={`signup-profile-${key}`}>
                            <YStack borderWidth={on ? 2 : 1} borderColor={on ? '$primary' : '$borderColor'} bg='$surface' borderRadius='$4' p='$3' space='$1'>
                                <Text color='$textPrimary' fontWeight='bold' fontSize='$5'>
                                    {translate(`Smayta.signup.profiles.${key}.title`)}
                                </Text>
                                <Text color='$textSecondary' fontSize='$3'>
                                    {translate(`Smayta.signup.profiles.${key}.hint`)}
                                </Text>
                            </YStack>
                        </Pressable>
                    );
                })}
                <BigButton
                    title={translate('Smayta.signup.next')}
                    onPress={() => setStep(vehicles.length > 1 || hasPlate(vehicles[0] ?? null) ? 'vehicle' : 'terms')}
                    disabled={!profile}
                    testID='signup-next'
                />
                {back('city')}
            </YStack>
        );
    }

    if (step === 'vehicle') {
        return (
            <YStack space='$3'>
                <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                    {translate('Smayta.signup.vehicleTitle')}
                </Text>
                {vehicles.length > 1 && (
                    <Chips options={vehicles.map((v) => ({ value: v, label: translate(`Smayta.vehicles.${v}`) }))} value={chosenVehicle} onChange={setVehicle} />
                )}
                {hasPlate(chosenVehicle) && <Field label={translate('Smayta.driver.plate')} value={plate} onChangeText={setPlate} autoCapitalize='characters' testID='signup-plate' />}
                <BigButton title={translate('Smayta.signup.next')} onPress={() => setStep('terms')} disabled={!chosenVehicle} testID='signup-next' />
                {back('profile')}
            </YStack>
        );
    }

    return (
        <YStack space='$3'>
            <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                {translate('Smayta.signup.termsTitle')}
            </Text>
            <Text color='$textSecondary'>{translate('Smayta.signup.termsHint')}</Text>
            <Button bg='transparent' onPress={() => Linking.openURL(config('TERMS_URL', ''))}>
                <Button.Text color='$textSecondary' textDecorationLine='underline'>
                    {translate('Smayta.signup.termsRead')}
                </Button.Text>
            </Button>
            <BigButton title={translate('Smayta.signup.termsAccept')} onPress={submit} loading={busy} disabled={!profile || !chosenVehicle} testID='signup-accept' />
            {back(vehicles.length > 1 || hasPlate(chosenVehicle) ? 'vehicle' : 'profile')}
        </YStack>
    );
};

export type StepState = 'done' | 'review' | 'fix' | 'todo';
export type DriverStep = { key: string; label: string; state: StepState };

/** Los pasos del alta con su estado: hecho, en revisión (cuenta como hecho), por corregir o por empezar. */
export const driverSteps = (me: MiTransportista): DriverStep[] => {
    const idState: StepState = me.identity === 'approved' ? 'done' : me.identity === 'pending' ? 'review' : me.identity === 'missing' ? 'todo' : 'fix';
    return [
        { key: 'terms', label: translate('Smayta.signup.stepTerms'), state: 'done' },
        ...(me.identity_required || me.identity !== 'missing' ? [{ key: 'identity', label: translate('Smayta.signup.stepIdentity'), state: idState }] : []),
        // Reparto con flota: elegir la flota (la confirma Smayta).
        ...(me.fleet?.profile
            ? [{ key: 'fleet', label: translate('Smayta.fleet.step'), state: (me.fleet.joined ? 'done' : me.fleet.requested ? 'review' : 'todo') as StepState }]
            : []),
        ...me.required_documents.map((kind): DriverStep => {
            const doc = me.documents.find((d) => d.kind === kind && d.status !== 'replaced');
            const state: StepState = !doc
                ? 'todo'
                : doc.status === 'rejected'
                  ? 'fix'
                  : doc.status === 'approved'
                    ? me.missing_documents.includes(kind)
                        ? 'fix'
                        : 'done'
                    : 'review';
            return { key: kind, label: translate(`Smayta.documents.${kind}`), state };
        }),
        {
            key: 'vehicle',
            label: translate('Smayta.signup.stepVehicle'),
            state: me.vehicle_kind && (!hasPlate(me.vehicle_kind) || me.vehicle_plate) ? 'done' : 'todo',
        },
        // Con una flota, le paga la flota: no hay datos de cobro propios.
        ...(me.fleet?.profile
            ? []
            : [{ key: 'payout', label: translate('Smayta.signup.stepPayout'), state: (!me.missing.length ? 'done' : me.payout_in_review ? 'review' : 'todo') as StepState }]),
    ];
};

const STATE_COLOR: Record<StepState, string> = { done: '$success', review: '$info', fix: '$error', todo: '$textSecondary' };

/**
 * Inicio del alta, como en las apps de VTC y reparto (Halim, 18-12-2026): la
 * bienvenida, dónde y cómo trabaja, la barra y cada paso con su estado; al
 * tocar uno se abre solo ese paso.
 */
export const DriverSteps = ({ me, onOpen }: { me: MiTransportista; onOpen?: (key: string) => void }) => {
    const steps = driverSteps(me);
    const left = steps.filter((s) => s.state === 'todo' || s.state === 'fix').length;
    const next = steps.find((s) => s.state === 'fix' || s.state === 'todo')?.key;
    const where = [me.city, me.work_profile ? translate(`Smayta.signup.profiles.${me.work_profile}.title`) : null].filter(Boolean).join(' · ');
    return (
        <YStack space='$2' testID='driver-steps'>
            <Text color='$textPrimary' fontSize='$7' fontWeight='bold'>
                {translate('Smayta.signup.welcome', { name: me.name.split(' ')[0] })}
            </Text>
            <Pressable disabled={!onOpen} onPress={() => onOpen?.('registration')} accessibilityRole={onOpen ? 'button' : undefined} testID='driver-change-registration'>
                <Text color='$textSecondary' fontSize='$2'>
                    {translate('Smayta.signup.registeredFor')}
                </Text>
                <Text color='$textPrimary' fontWeight='bold' testID='driver-steps-where'>
                    {(where || translate('Smayta.signup.registrationChange')) + (onOpen ? '  ⌄' : '')}
                </Text>
            </Pressable>
            <Text color='$textSecondary'>{left ? translate('Smayta.signup.stepsLeft', { count: left }) : translate('Smayta.signup.stepsDone')}</Text>
            <XStack space='$1'>
                {steps.map((s) => (
                    <YStack key={s.key} flex={1} height={4} borderRadius={2} bg={s.state === 'done' || s.state === 'review' ? '$success' : '$borderColor'} />
                ))}
            </XStack>
            {steps.map((s) => {
                const tappable = Boolean(onOpen) && s.key !== 'terms';
                return (
                    <Pressable key={s.key} disabled={!tappable} onPress={() => onOpen?.(s.key)} accessibilityRole={tappable ? 'button' : undefined} testID={`driver-open-${s.key}`}>
                        <XStack alignItems='center' space='$2' py='$2' borderBottomWidth={1} borderColor='$borderColor' testID={`driver-step-${s.key}`}>
                            <Text color={STATE_COLOR[s.state]} width={18}>
                                {s.state === 'done' || s.state === 'review' ? '✓' : s.state === 'fix' ? '!' : '○'}
                            </Text>
                            <YStack flex={1}>
                                <Text color='$textPrimary'>{s.label}</Text>
                                <Text color={s.key === next ? '$info' : STATE_COLOR[s.state]} fontSize='$2'>
                                    {translate(s.key === next ? 'Smayta.signup.nextRecommended' : `Smayta.signup.state.${s.state}`)}
                                </Text>
                            </YStack>
                            {tappable && (
                                <Text color='$textSecondary' fontSize='$6'>
                                    ›
                                </Text>
                            )}
                        </XStack>
                    </Pressable>
                );
            })}
        </YStack>
    );
};

/**
 * Reparto con flota: elige la flota (empresa de transporte de Smayta) con la
 * que va a repartir. La flota le da de alta en la Seguridad Social y le paga;
 * Smayta confirma que es de ella.
 */
export const ChooseFleet = ({ me, onSaved }: { me: MiTransportista; onSaved: (me: MiTransportista) => void }) => {
    const [fleets, setFleets] = useState<Fleet[] | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const joined = me.fleet?.joined ?? null;
    const requested = me.fleet?.requested?.id ?? null;

    useEffect(() => {
        let alive = true;
        smayta
            .fleets()
            .then((list) => alive && setFleets(list))
            .catch((err) => {
                if (alive) setFleets([]);
                toast.error(smaytaErrorMessage(err));
            });
        return () => {
            alive = false;
        };
    }, []);

    const choose = async (id: string) => {
        setBusy(id);
        try {
            onSaved(await smayta.saveTransportista({ fleet_request_id: id }));
            toast.success(translate('Smayta.fleet.requested'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(null);
        }
    };

    return (
        <YStack space='$3' testID='driver-fleet'>
            <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                {translate('Smayta.fleet.title')}
            </Text>
            <Text color='$textSecondary'>{translate('Smayta.fleet.intro')}</Text>
            {joined ? (
                <Card tone='success'>
                    <Text color='$successText' fontWeight='bold'>
                        {translate('Smayta.fleet.joined', { name: joined.name })}
                    </Text>
                </Card>
            ) : fleets === null ? (
                <Text color='$textSecondary'>{translate('Smayta.fleet.loading')}</Text>
            ) : !fleets.length ? (
                <Card tone='warning'>
                    <Text color='$warningText'>{translate('Smayta.fleet.none')}</Text>
                </Card>
            ) : (
                fleets.map((f) => {
                    const on = f.id === requested;
                    return (
                        <Pressable
                            key={f.id}
                            disabled={!!busy || on}
                            onPress={() => choose(f.id)}
                            accessibilityRole='radio'
                            accessibilityState={{ checked: on }}
                            testID={`fleet-${f.id}`}
                        >
                            <YStack borderWidth={on ? 2 : 1} borderColor={on ? '$primary' : '$borderColor'} bg='$surface' borderRadius='$4' p='$3' space='$1'>
                                <Text color='$textPrimary' fontWeight='bold' fontSize='$5'>
                                    {f.name}
                                </Text>
                                {!!(f.city || f.phone) && (
                                    <Text color='$textSecondary' fontSize='$3'>
                                        {[f.city, f.phone].filter(Boolean).join(' · ')}
                                    </Text>
                                )}
                                <Text color={on ? '$info' : '$textSecondary'} fontSize='$2'>
                                    {translate(on ? 'Smayta.fleet.waiting' : busy === f.id ? 'Smayta.fleet.sending' : 'Smayta.fleet.choose')}
                                </Text>
                            </YStack>
                        </Pressable>
                    );
                })
            )}
        </YStack>
    );
};

/**
 * Cambiar dónde y cómo trabaja desde el inicio del alta (como «Cambia las
 * opciones de registro» de las apps de VTC y reparto): ciudad, perfil y
 * vehículo, con el aviso de que pueden pedirse otros documentos.
 */
export const ChangeRegistration = ({ me, onSaved }: { me: MiTransportista; onSaved: (me: MiTransportista) => void }) => {
    const country: 'ES' | 'DZ' = me.country?.toUpperCase() === 'DZ' ? 'DZ' : 'ES';
    const [city, setCity] = useState(me.city ?? '');
    const [profile, setProfile] = useState<string | null>(me.work_profile ?? null);
    const [vehicle, setVehicle] = useState<VehicleKind | null>(me.vehicle_kind ?? null);
    const [plate, setPlate] = useState(me.vehicle_plate ?? '');
    const [busy, setBusy] = useState(false);
    const vehicles = vehiclesFor(country, profile);
    const chosenVehicle = vehicles.length === 1 ? vehicles[0] : vehicle && vehicles.includes(vehicle) ? vehicle : null;
    const changed = city.trim() !== (me.city ?? '') || profile !== (me.work_profile ?? null) || chosenVehicle !== me.vehicle_kind || (hasPlate(chosenVehicle) && plate.trim() !== (me.vehicle_plate ?? ''));

    const confirm = async () => {
        if (!profile || !chosenVehicle) return;
        setBusy(true);
        try {
            onSaved(
                await smayta.saveTransportista({
                    city: city.trim(),
                    work_profile: profile,
                    vehicle_kind: chosenVehicle,
                    vehicle_plate: hasPlate(chosenVehicle) ? plate.trim() || null : null,
                })
            );
            toast.success(translate('Smayta.signup.registrationSaved'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <YStack space='$3' testID='driver-registration'>
            <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                {translate('Smayta.signup.registrationTitle')}
            </Text>
            <Field label={translate('Smayta.signup.city')} value={city} onChangeText={setCity} autoComplete='postal-address-locality' testID='registration-city' />
            <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                {translate('Smayta.signup.profileTitle')}
            </Text>
            {profilesFor(country).map((key) => {
                const on = key === profile;
                return (
                    <Pressable
                        key={key}
                        onPress={() => {
                            setProfile(key);
                            setVehicle(null);
                        }}
                        accessibilityRole='radio'
                        accessibilityState={{ checked: on }}
                        testID={`registration-profile-${key}`}
                    >
                        <YStack borderWidth={on ? 2 : 1} borderColor={on ? '$primary' : '$borderColor'} bg='$surface' borderRadius='$4' p='$3' space='$1'>
                            <Text color='$textPrimary' fontWeight='bold' fontSize='$5'>
                                {translate(`Smayta.signup.profiles.${key}.title`)}
                            </Text>
                            <Text color='$textSecondary' fontSize='$3'>
                                {translate(`Smayta.signup.profiles.${key}.hint`)}
                            </Text>
                        </YStack>
                    </Pressable>
                );
            })}
            {vehicles.length > 1 && (
                <Chips options={vehicles.map((v) => ({ value: v, label: translate(`Smayta.vehicles.${v}`) }))} value={chosenVehicle} onChange={setVehicle} />
            )}
            {hasPlate(chosenVehicle) && <Field label={translate('Smayta.driver.plate')} value={plate} onChangeText={setPlate} autoCapitalize='characters' testID='registration-plate' />}
            <Card tone='warning'>
                <Text color='$warningText' fontWeight='bold'>
                    {translate('Smayta.signup.registrationEffectTitle')}
                </Text>
                <Text color='$warningText'>{translate('Smayta.signup.registrationEffect')}</Text>
            </Card>
            <BigButton
                title={translate('Smayta.signup.registrationConfirm')}
                onPress={confirm}
                loading={busy}
                disabled={!changed || !profile || !chosenVehicle || city.trim().length < 2}
                testID='registration-confirm'
            />
        </YStack>
    );
};

/**
 * Después de enviar un documento en el alta, como en las apps de VTC y
 * reparto: «Gracias», cuándo se revisa y el siguiente paso.
 */
export const DocumentSent = ({ me, kind, onNext, onDone }: { me: MiTransportista; kind: DocumentKind; onNext: (key: string) => void; onDone: () => void }) => {
    const next = driverSteps(me).find((s) => (s.state === 'todo' || s.state === 'fix') && s.key !== 'terms');
    return (
        <YStack space='$3' testID='driver-document-sent'>
            <Card tone='success'>
                <Text color='$successText' fontSize='$8' fontWeight='bold'>
                    {translate('Smayta.documents.sentTitle')}
                </Text>
                <Text color='$successText'>{translate('Smayta.documents.sentBody', { document: translate(`Smayta.documents.${kind}`) })}</Text>
            </Card>
            {next ? (
                <>
                    <Text color='$textSecondary'>{translate('Smayta.signup.nextRecommended')}</Text>
                    <BigButton title={next.label} onPress={() => onNext(next.key)} testID='driver-sent-next' />
                    <BigButton tone='info' title={translate('Smayta.signup.backToSteps')} onPress={onDone} testID='driver-sent-done' />
                </>
            ) : (
                <BigButton title={translate('Smayta.signup.backToSteps')} onPress={onDone} testID='driver-sent-done' />
            )}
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
    // Mientras no está activo, la lista de pasos es el inicio y cada paso se abre solo.
    const [open, setOpen] = useState<string | null>(null);
    // Documento recién enviado durante el alta: pantalla de «Gracias» antes de volver a los pasos.
    const [sent, setSent] = useState<DocumentKind | null>(null);
    const hub = me.status !== 'active';
    const visible = (key: string) => !hub || open === key;
    const spanishTax = me.country?.toUpperCase() === 'ES';

    const upload = async (kind: DocumentKind, photo: PhotoFile, expiresAt: string | null) => {
        setUploading(kind);
        try {
            onChange(await smayta.uploadDocument(kind, photo, expiresAt, kind === 'alta_fiscal' && spanishTax ? csv.trim() || undefined : undefined));
            if (hub) setSent(kind);
            else toast.success(translate('Smayta.driver.uploaded'));
            setOpen(null);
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
            {hub && open && <BigButton tone='info' title={translate('Smayta.signup.backToSteps')} onPress={() => setOpen(null)} testID='driver-back-to-steps' />}
            {hub && sent && !open && (
                <DocumentSent
                    me={me}
                    kind={sent}
                    onNext={(key) => {
                        setSent(null);
                        setOpen(key);
                    }}
                    onDone={() => setSent(null)}
                />
            )}
            {hub && !open && !sent && <DriverSteps me={me} onOpen={setOpen} />}
            {hub && open === 'fleet' && (
                <ChooseFleet
                    me={me}
                    onSaved={(saved) => {
                        onChange(saved);
                        setOpen(null);
                    }}
                />
            )}
            {hub && open === 'registration' && (
                <ChangeRegistration
                    me={me}
                    onSaved={(saved) => {
                        onChange(saved);
                        setOpen(null);
                    }}
                />
            )}
            {!open && !(hub && sent) && <Card tone={me.status === 'active' ? 'success' : 'warning'}>
                <Text color={me.status === 'active' ? '$successText' : '$warningText'} fontSize='$6' fontWeight='bold'>
                    {translate(`Smayta.driver.status.${me.status}`)}
                </Text>
                <Text color={me.status === 'active' ? '$successText' : '$warningText'}>{statusText}</Text>
            </Card>}

            {visible('identity') && <YStack space='$2'>
                <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                    {translate('Smayta.driver.identityTitle')}
                </Text>
                <Card tone={identityTone}>
                    <Text color={`$${identityTone}Text`}>{translate(`Smayta.identity.state.${me.identity}`)}</Text>
                    {(me.identity === 'missing' || me.identity === 'rejected' || me.identity === 'expired') && (
                        <BigButton tone='info' title={translate('Smayta.identity.start')} onPress={() => navigation.navigate('SmaytaIdentity', { country: me.country })} />
                    )}
                </Card>
            </YStack>}

            {me.required_documents.some(visible) && <YStack space='$2'>
                {!hub && <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                    {translate('Smayta.driver.documentsTitle')}
                </Text>}
                {me.required_documents.filter(visible).map((kind) => {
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
                            {hub && (!doc || missing || doc.status === 'rejected') && <Text color={`$${tone}Text`} fontSize='$3'>{translate('Smayta.documents.photoTips')}</Text>}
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
            </YStack>}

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

            {visible('vehicle') && <VehicleData me={me} onChange={onChange} />}

            {visible('payout') && !me.fleet?.profile && <PayoutData me={me} onChange={onChange} />}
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
