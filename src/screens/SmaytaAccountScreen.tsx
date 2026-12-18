import React, { useCallback, useRef, useState } from 'react';
import { Linking, RefreshControl, ScrollView, Switch } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Button, Separator, Spinner, Text, XStack, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { config } from '../utils';
import { useAuth } from '../contexts/AuthContext';
import { toast } from '../utils/toast';
import { smayta, getSmaytaToken, getSmaytaSessionRevision, smaytaWebUrl, smaytaWebCountry, type MiTransportista, type Cartera, type DriverScore } from '../utils/smayta-api';
import { formatMoney } from '../utils/smayta-order';
import { documentsToUpload } from '../utils/work-profiles';
import { BigButton, Card, Field, smaytaErrorMessage } from '../components/SmaytaUi';
import SmaytaSocialLogin from '../components/SmaytaSocialLogin';
import SmaytaAccountContacts from '../components/SmaytaAccountContacts';

/**
 * «Mi cuenta Smayta» en la app del conductor: entrar o crear la cuenta (la
 * misma de smayta.es) y, con ella, el alta de conductor, los documentos, la
 * verificación de identidad y el saldo.
 */
const SmaytaAccountScreen = ({ route }) => {
    const navigation = useNavigation();
    const { managedCountry, accessReady, login, isSendingCode } = useAuth();
    const requestingCode = useRef(false);
    const goal = route?.params?.goal as 'signup' | 'wallet' | undefined;
    const [token, setToken] = useState(getSmaytaToken());
    const [loading, setLoading] = useState(false);
    const [restoring,setRestoring]=useState(true);
    const [me, setMe] = useState<any>(null);
    const [driver, setDriver] = useState<MiTransportista | null>(null);
    const [cartera, setCartera] = useState<Cartera | null>(null);
    // Argelia: versión de la política que falta aceptar (entró con Google o la política cambió).
    const [privacidad, setPrivacidad] = useState<string | null>(null);
    const [pendingGoal, setPendingGoal] = useState<string | null>(null);

    const checkPrivacy = useCallback(async () => {
        if (smaytaWebCountry() !== 'dz' || !getSmaytaToken()) {
            setPrivacidad(null);
            return null;
        }
        const revision=getSmaytaSessionRevision();
        try {
            const e = await smayta.privacyStatus();
            if(revision!==getSmaytaSessionRevision())return null;
            const v = e.pendiente ? e.version : null;
            setPrivacidad(v);
            return v;
        } catch {
            return null;
        }
    }, []);

    const load = useCallback(async () => {
        if (!getSmaytaToken()) return;
        const revision=getSmaytaSessionRevision();
        setLoading(true);
        try {
            void checkPrivacy();
            const [customer, transportista] = await Promise.all([smayta.me(), smayta.transportista()]);
            const wallet=await smayta.cartera().catch(()=>null);
            if(revision!==getSmaytaSessionRevision()){if(!getSmaytaToken()){setToken(null);setMe(null);setDriver(null);setCartera(null);}return;}
            setMe(customer);
            setDriver(transportista);
            setCartera(wallet);
        } catch (err) {
            if(revision===getSmaytaSessionRevision())toast.error(smaytaErrorMessage(err));
            if(revision===getSmaytaSessionRevision()||!getSmaytaToken())setToken(getSmaytaToken());
        } finally {
            if(revision===getSmaytaSessionRevision()||!getSmaytaToken())setLoading(false);
        }
    }, [checkPrivacy]);

    useFocusEffect(
        useCallback(() => {
            let alive=true;setRestoring(true);
            void smayta.restore().then(()=>{if(alive){setToken(getSmaytaToken());void load();}}).catch(err=>{if(alive)toast.error(smaytaErrorMessage(err));}).finally(()=>{if(alive)setRestoring(false);});
            return()=>{alive=false;};
        }, [load])
    );

    const goTo = (g: string | null | undefined) => {
        if (g === 'wallet') navigation.navigate('SmaytaWallet');
        if (g === 'signup') navigation.navigate('SmaytaDriver');
        if (g === 'messages') navigation.navigate('SmaytaMessages');
    };

    const onLoggedIn = async () => {
        setToken(getSmaytaToken());
        await load();
        // Con la política sin aceptar, primero el aviso; después, adonde iba.
        if (await checkPrivacy()) setPendingGoal(goal ?? null);
        else goTo(goal);
    };

    const signOut = async () => {
        setToken(null);
        setMe(null);
        setDriver(null);
        setCartera(null);
        setPrivacidad(null);
        setLoading(false);
        try{await smayta.logout();}catch(err){toast.error(smaytaErrorMessage(err));}
    };

    if(restoring)return <YStack flex={1} alignItems="center" justifyContent="center"><Spinner/></YStack>;
    if (!token) return <SignIn onDone={onLoggedIn} />;

    if (privacidad) {
        return (
            <PrivacyNotice
                version={privacidad}
                onAccepted={() => {
                    setPrivacidad(null);
                    goTo(pendingGoal);
                    setPendingGoal(null);
                }}
                onSignOut={signOut}
            />
        );
    }

    const pilotPhone = config('SMAYTA_ENTORNO') === 'pruebas' && managedCountry && accessReady &&
        driver?.status === 'active' && driver.driver_app && Boolean(me) ? driver.phone : null;

    const openPilotTrips = async () => {
        if (!pilotPhone || requestingCode.current || !getSmaytaToken()) return;
        requestingCode.current = true;
        const revision = getSmaytaSessionRevision();
        try {
            await login(pilotPhone);
            if (revision === getSmaytaSessionRevision()) navigation.navigate('PhoneLoginVerify');
        } catch (error) {
            if (revision === getSmaytaSessionRevision()) toast.error(smaytaErrorMessage(error));
        } finally {
            requestingCode.current = false;
        }
    };

    const wallet = cartera?.wallet;
    const balances = cartera?.driver?.balances ?? [];

    return (
        <ScrollView style={{ flex: 1 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
            <YStack p='$4' space='$4'>
                <YStack>
                    <Text color='$textSecondary' fontSize='$3'>
                        {translate('Smayta.account.signedInAs')}
                    </Text>
                    <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                        {me ? [me.first_name, me.last_name].filter(Boolean).join(' ') || me.email : '…'}
                    </Text>
                    {me?.email && <Text color='$textSecondary'>{me.email}</Text>}
                </YStack>

                {me?.id && <SmaytaAccountContacts key={me.id} />}

                <Card tone={driver?.status === 'active' ? 'success' : driver ? 'warning' : 'info'}>
                    <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                        {translate('Smayta.account.driverTitle')}
                    </Text>
                    <Text color='$textPrimary'>
                        {!driver
                            ? translate('Smayta.account.driverNone')
                            : driver.status === 'active'
                              ? translate(driver.driver_app ? 'Smayta.account.driverActive' : 'Smayta.account.driverActiveNoApp')
                              : driver.status === 'suspended'
                                ? translate('Smayta.account.driverSuspended')
                                : documentsToUpload(driver)
                                  ? translate('Smayta.account.driverPending', { count: documentsToUpload(driver) })
                                  : translate('Smayta.account.driverReviewing')}
                    </Text>
                    {pilotPhone && <BigButton tone='primary' title={translate('PhoneLoginScreen.sendVerificationCode')} loading={isSendingCode} onPress={openPilotTrips} />}
                    <BigButton tone='info' title={translate(driver ? 'Smayta.account.openDriver' : 'Smayta.account.startSignup')} onPress={() => navigation.navigate('SmaytaDriver')} />
                </Card>

                {driver && (
                    <Card>
                        <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                            {translate('Smayta.vehicleCheck.title')}
                        </Text>
                        <Text color='$textSecondary'>{translate('Smayta.vehicleCheck.cardText')}</Text>
                        <BigButton tone='info' title={translate('Smayta.vehicleCheck.open')} onPress={() => navigation.navigate('SmaytaVehicle')} />
                    </Card>
                )}

                {driver?.score && <ScoreCard score={driver.score} />}

                <Card>
                    <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                        {translate('Smayta.wallet.title')}
                    </Text>
                    {wallet?.enabled && (
                        <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                            {formatMoney(wallet.balance, wallet.currency_code.toUpperCase())}
                        </Text>
                    )}
                    {balances.map((b) => (
                        <XStack key={b.currency_code} justifyContent='space-between'>
                            <Text color='$textSecondary'>{translate('Smayta.wallet.earnedAvailable')}</Text>
                            <Text color='$textPrimary' fontWeight='bold'>
                                {formatMoney(b.available, b.currency_code.toUpperCase())}
                            </Text>
                        </XStack>
                    ))}
                    <BigButton tone='info' title={translate('Smayta.wallet.open')} onPress={() => navigation.navigate('SmaytaWallet')} />
                </Card>

                <Separator />
                <Button
                    bg='transparent'
                    onPress={signOut}
                >
                    <Button.Text color='$errorText'>{translate('Smayta.account.signOut')}</Button.Text>
                </Button>
            </YStack>
        </ScrollView>
    );
};

const percent = (n: number | null) => (n === null ? translate('Smayta.score.noData') : `${Math.round(n * 100)} %`);

/** Mis puntos: los que deciden a quién se ofrece antes cada viaje. */
const ScoreCard = ({ score }: { score: DriverScore }) => {
    const rows: [string, string][] = [
        [
            translate('Smayta.score.rating'),
            score.rating_avg === null ? translate('Smayta.score.noRatings') : translate('Smayta.score.ratingValue', { average: score.rating_avg.toFixed(1), count: score.ratings }),
        ],
        [translate('Smayta.score.punctuality'), percent(score.punctuality)],
        [translate('Smayta.score.acceptance'), percent(score.acceptance)],
        [translate('Smayta.score.delivered'), String(score.delivered)],
    ];
    return (
        <Card tone={score.score >= 70 ? 'success' : score.score >= 50 ? 'info' : 'warning'}>
            <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                {translate('Smayta.score.title')}
            </Text>
            <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                {translate('Smayta.score.value', { score: Math.round(score.score) })}
            </Text>
            {rows.map(([label, value]) => (
                <XStack key={label} justifyContent='space-between' space='$2'>
                    <Text color='$textSecondary' flexShrink={1}>
                        {label}
                    </Text>
                    <Text color='$textPrimary' fontWeight='bold'>
                        {value}
                    </Text>
                </XStack>
            ))}
            {score.is_new && <Text color='$textPrimary'>{translate('Smayta.score.newDriver')}</Text>}
            <Text color='$textSecondary' fontSize='$3'>
                {translate('Smayta.score.hint')}
            </Text>
            <Text color='$textSecondary' fontSize='$3'>
                {translate('Smayta.score.exclusive')}
            </Text>
        </Card>
    );
};

/** Argelia (ley 18-07): aceptar la política de datos antes de seguir con la cuenta. */
const PrivacyNotice = ({ version, onAccepted, onSignOut }: { version: string; onAccepted: () => void; onSignOut: () => void }) => {
    const [marcada, setMarcada] = useState(false);
    const [busy, setBusy] = useState(false);
    const aceptar = async () => {
        setBusy(true);
        try {
            const r = await smayta.acceptPrivacy(version);
            if (!r.pendiente) onAccepted();
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };
    return (
        <ScrollView style={{ flex: 1 }}>
            <YStack p='$4' space='$4' testID='smayta-privacy-notice'>
                <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                    {translate('Smayta.account.privacyTitle')}
                </Text>
                <Text color='$textPrimary' fontSize='$4'>
                    {translate('Smayta.account.privacyText')}
                </Text>
                <XStack space='$3' alignItems='center'>
                    <Switch value={marcada} onValueChange={setMarcada} testID='smayta-privacy-notice-switch' />
                    <Text color='$textPrimary' fontSize='$4' flex={1}>
                        {translate('Smayta.account.privacyAccept')}{' '}
                        <Text
                            color='$textPrimary'
                            textDecorationLine='underline'
                            onPress={() => Linking.openURL(`${smaytaWebUrl()}/${smaytaWebCountry()}/info/donnees-personnelles`)}
                        >
                            {translate('Smayta.account.privacyPolicy')}
                        </Text>{' '}
                        {translate('Smayta.account.privacyLaw')}
                    </Text>
                </XStack>
                <BigButton tone='primary' title={translate('Smayta.account.privacyContinue')} onPress={aceptar} loading={busy} disabled={!marcada} />
                <Button bg='transparent' onPress={onSignOut}>
                    <Button.Text color='$errorText'>{translate('Smayta.account.signOut')}</Button.Text>
                </Button>
            </YStack>
        </ScrollView>
    );
};

const SignIn = ({ onDone }: { onDone: () => void }) => {
    const [mode, setMode] = useState<'login' | 'register'>('login');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [phone, setPhone] = useState('');
    const [privacy, setPrivacy] = useState(false);
    const [busy, setBusy] = useState(false);
    const isRegister = mode === 'register';
    // Argelia (ley 18-07): la casilla de la política de datos es obligatoria para crear la cuenta.
    const country = smaytaWebCountry();
    const privacyRequired = country === 'dz';
    const ready =
        /\S+@\S+\.\S+/.test(email.trim()) && password.length >= (isRegister ? 8 : 1) && (!isRegister || (firstName.trim() && lastName.trim() && /^\+?[0-9 ]{6,20}$/.test(phone.trim()) && (privacy || !privacyRequired)));

    const submit = async () => {
        setBusy(true);
        try {
            if (isRegister) {
                await smayta.register({ email, password, first_name: firstName, last_name: lastName, phone, privacy: privacyRequired && privacy });
            } else {
                await smayta.login(email, password);
            }
            onDone();
        } catch (err) {
            toast.error(isRegister ? smaytaErrorMessage(err) : translate('Smayta.errors.login'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps='handled'>
            <YStack p='$4' space='$3'>
                <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                    {translate(isRegister ? 'Smayta.account.registerTitle' : 'Smayta.account.loginTitle')}
                </Text>
                <Text color='$textSecondary' fontSize='$4'>
                    {translate('Smayta.account.sameAccount')}
                </Text>
                {isRegister && (
                    <>
                        <Field label={translate('Smayta.account.firstName')} value={firstName} onChangeText={setFirstName} autoComplete='given-name' />
                        <Field label={translate('Smayta.account.lastName')} value={lastName} onChangeText={setLastName} autoComplete='family-name' />
                        <Field
                            label={translate('Smayta.account.phone')}
                            hint={translate('Smayta.account.phoneHint')}
                            value={phone}
                            onChangeText={setPhone}
                            keyboardType='phone-pad'
                            autoComplete='tel'
                            placeholder={country === 'dz' ? '+213 600 000 000' : '+34 600 000 000'}
                        />
                    </>
                )}
                <Field label={translate('Smayta.account.email')} value={email} onChangeText={setEmail} keyboardType='email-address' autoCapitalize='none' autoComplete='email' />
                <Field
                    label={translate('Smayta.account.password')}
                    hint={isRegister ? translate('Smayta.account.passwordHint') : undefined}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoCapitalize='none'
                />
                {isRegister && privacyRequired && (
                    <XStack space='$3' alignItems='center'>
                        <Switch value={privacy} onValueChange={setPrivacy} testID='smayta-privacy-switch' />
                        <Text color='$textPrimary' fontSize='$4' flex={1}>
                            {translate('Smayta.account.privacyAccept')}{' '}
                            <Text
                                color='$textPrimary'
                                textDecorationLine='underline'
                                onPress={() => Linking.openURL(`${smaytaWebUrl()}/${smaytaWebCountry()}/info/donnees-personnelles`)}
                            >
                                {translate('Smayta.account.privacyPolicy')}
                            </Text>{' '}
                            {translate('Smayta.account.privacyLaw')}
                        </Text>
                    </XStack>
                )}
                <BigButton tone='primary' title={translate(isRegister ? 'Smayta.account.register' : 'Smayta.account.login')} onPress={submit} loading={busy} disabled={!ready} />
                <Button bg='transparent' onPress={() => setMode(isRegister ? 'login' : 'register')}>
                    <Button.Text color='$textPrimary' textDecorationLine='underline'>
                        {translate(isRegister ? 'Smayta.account.haveAccount' : 'Smayta.account.noAccount')}
                    </Button.Text>
                </Button>
                {!isRegister && (
                    <Button bg='transparent' onPress={() => Linking.openURL(`${smaytaWebUrl()}/${smaytaWebCountry()}/reset-password`)}>
                        <Button.Text color='$textSecondary'>{translate('Smayta.account.forgotPassword')}</Button.Text>
                    </Button>
                )}
                {busy && <Spinner />}
                <SmaytaSocialLogin onDone={onDone} />
            </YStack>
        </ScrollView>
    );
};

export default SmaytaAccountScreen;
