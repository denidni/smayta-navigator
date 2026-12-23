import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { SvgXml } from 'react-native-svg';
import { Spinner, Text, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { smayta, getSmaytaToken, SmaytaApiError, type TripCollect } from '../utils/smayta-api';
import { formatMoney, markTripPaid } from '../utils/smayta-order';
import { nfcState, openNfcSettings, showByNfc, stopNfc, type NfcState } from '../utils/smayta-nfc';
import { BigButton, Card, smaytaErrorMessage } from '../components/SmaytaUi';

/** Cada cuánto se pregunta si el cliente ya ha pagado. */
const POLL_MS = 3000;
const QR_SIZE = 240;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * «Cobrar con SmaytaPay»: el cliente acerca su móvil (o escanea el QR), confirma
 * en Smayta y el viaje queda pagado con su saldo. El dinero va a Smayta: el
 * conductor no cobra efectivo, recupera la comisión adelantada y lo suyo va a
 * sus ganancias al entregar.
 */
const SmaytaCollectScreen = ({ route }) => {
    const navigation = useNavigation<any>();
    const tripId = String(route?.params?.tripId ?? '');
    const [cobro, setCobro] = useState<TripCollect | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [nfc, setNfc] = useState<NfcState>('none');
    const [now, setNow] = useState(() => Date.now());
    const [signedIn, setSignedIn] = useState(!!getSmaytaToken());
    const [focused, setFocused] = useState(false);
    const live = useRef(false);

    // El enlace solo viene al pedirlo; «pendiente» al preguntar cómo va no cambia nada (puede ser de un enlace anterior).
    const apply = useCallback(
        (next: TripCollect) => {
            // Aunque la respuesta llegue con otra pantalla delante, el viaje ya no pide efectivo.
            if (next.status === 'paid') markTripPaid(tripId);
            if (!live.current) return;
            setCobro((prev) => {
                // Pagado es definitivo: una respuesta atrasada no vuelve a pedir el dinero.
                if (prev?.status === 'paid') return prev;
                return next.status === 'pending' && !next.url && prev?.url ? prev : next;
            });
        },
        [tripId]
    );

    const open = useCallback(async () => {
        if (!getSmaytaToken()) return setSignedIn(false);
        setSignedIn(true);
        setLoading(true);
        setError(null);
        try {
            apply(await smayta.openCollect(tripId));
        } catch (err) {
            if (!live.current) return;
            if (err instanceof SmaytaApiError && err.status === 401) setSignedIn(false);
            else setError(smaytaErrorMessage(err));
        } finally {
            if (live.current) setLoading(false);
        }
    }, [apply, tripId]);

    useFocusEffect(
        useCallback(() => {
            live.current = true;
            setFocused(true);
            nfcState().then(setNfc);
            open();
            // Al volver de los ajustes puede haber encendido el NFC.
            const sub = AppState.addEventListener('change', (state) => {
                if (state === 'active') nfcState().then(setNfc);
            });
            return () => {
                live.current = false;
                setFocused(false);
                sub.remove();
                stopNfc();
            };
        }, [open])
    );

    const url = cobro?.status === 'pending' ? cobro.url : null;
    const expiresAt = cobro?.expires_at ?? null;
    const left = url && expiresAt ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000)) : 0;
    // Por NFC, solo mientras se ve el código: con un error o sin entrar, no.
    const showing = signedIn && !error && !!url && left > 0;

    // Solo con esta pantalla delante; con la app en segundo plano se calla el módulo nativo.
    useEffect(() => {
        if (!focused || !showing || !url || !expiresAt) return;
        showByNfc(url, expiresAt);
        return () => {
            stopNfc();
        };
    }, [focused, showing, url, expiresAt, nfc]);

    useEffect(() => {
        if (!url) return;
        setNow(Date.now());
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [url]);

    // Se sigue preguntando un poco después de caducar: el cliente puede haber pagado en el último segundo.
    const [polls, setPolls] = useState(0);
    const asking = signedIn && !!url && (left > 0 || Date.now() - new Date(expiresAt ?? 0).getTime() < 30_000);
    useEffect(() => {
        if (!focused || !asking) return;
        const id = setTimeout(() => {
            smayta
                .collectStatus(tripId)
                // Caducado sin pagar: se queda la pantalla para enseñarlo otra vez.
                .then((next) => next.status !== 'available' && apply(next))
                .catch((err) => {
                    // Sin sesión no se sabría si ha pagado: se pide entrar otra vez.
                    if (live.current && err instanceof SmaytaApiError && err.status === 401) setSignedIn(false);
                })
                .finally(() => live.current && setPolls((n) => n + 1));
        }, POLL_MS);
        return () => clearTimeout(id);
    }, [focused, asking, polls, tripId, apply]);

    const amount = cobro ? formatMoney(cobro.amount, cobro.currency_code.toUpperCase()) : '';

    return (
        <ScrollView style={{ flex: 1 }}>
            <YStack p='$4' space='$4'>
                {!signedIn ? (
                    <Card tone='info'>
                        <Text color='$infoText' fontSize='$5'>
                            {translate('Smayta.collect.login')}
                        </Text>
                        <BigButton tone='info' title={translate('Smayta.collect.loginButton')} onPress={() => navigation.navigate('SmaytaAccount', { goal: 'collect' })} />
                    </Card>
                ) : cobro?.status === 'paid' ? (
                    <Card tone='success'>
                        <Text color='$successText' fontSize='$8' fontWeight='bold'>
                            {translate('Smayta.collect.paid')}
                        </Text>
                        <Text color='$successText' fontSize='$10' fontWeight='bold'>
                            {amount}
                        </Text>
                        <Text color='$successText' fontSize='$5'>
                            {translate('Smayta.collect.paidText')}
                        </Text>
                        <BigButton tone='info' title={translate('Smayta.collect.back')} onPress={() => navigation.goBack()} />
                    </Card>
                ) : cobro?.status === 'off' ? (
                    <Card tone='warning'>
                        <Text color='$warningText' fontSize='$5'>
                            {translate('Smayta.collect.off')}
                        </Text>
                    </Card>
                ) : error ? (
                    <Card tone='error'>
                        <Text color='$errorText' fontSize='$5'>
                            {error}
                        </Text>
                        <BigButton tone='info' title={translate('Smayta.collect.retry')} onPress={open} loading={loading} />
                    </Card>
                ) : !cobro ? (
                    <YStack py='$8' alignItems='center'>
                        <Spinner />
                    </YStack>
                ) : (
                    <YStack space='$4'>
                        <YStack alignItems='center'>
                            <Text color='$textSecondary' fontSize='$4'>
                                {translate('Smayta.collect.amount')}
                            </Text>
                            <Text color='$textPrimary' fontSize='$12' fontWeight='bold'>
                                {amount}
                            </Text>
                        </YStack>
                        {showing ? (
                            <YStack space='$4'>
                                <Text color='$textPrimary' fontSize='$5' textAlign='center'>
                                    {translate(nfc === 'on' ? 'Smayta.collect.tap' : 'Smayta.collect.scan')}
                                </Text>
                                {!!cobro.qr_svg && (
                                    <YStack alignSelf='center' p='$3' borderRadius='$4' style={{ backgroundColor: '#ffffff' }} accessibilityLabel={translate('Smayta.collect.qr')}>
                                        <SvgXml xml={cobro.qr_svg} width={QR_SIZE} height={QR_SIZE} />
                                    </YStack>
                                )}
                                <Text color='$textSecondary' fontSize='$4' textAlign='center'>
                                    {translate('Smayta.collect.waiting', { time: clock(left) })}
                                </Text>
                                {nfc === 'off' && <BigButton tone='info' title={translate('Smayta.collect.turnOnNfc')} onPress={openNfcSettings} />}
                            </YStack>
                        ) : (
                            <YStack space='$4'>
                                <Text color='$textPrimary' fontSize='$5' textAlign='center'>
                                    {translate('Smayta.collect.expired')}
                                </Text>
                                <BigButton title={translate('Smayta.collect.again')} onPress={open} loading={loading} />
                            </YStack>
                        )}
                        <Text color='$textSecondary' fontSize='$3'>
                            {translate('Smayta.collect.note')}
                        </Text>
                    </YStack>
                )}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaCollectScreen;
