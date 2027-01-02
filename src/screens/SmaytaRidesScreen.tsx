import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Spinner, Text, XStack, YStack } from 'tamagui';
import { useLocation } from '../contexts/LocationContext';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { smayta, getSmaytaToken, SmaytaApiError } from '../utils/smayta-api';
import { formatMoney, navigateTo } from '../utils/smayta-order';
import {
    alertNewRides,
    positionOf,
    rideErrorKey,
    RIDES_POSITION_MS,
    MAX_POSITION_AGE_MS,
    RIDES_GIVE_UP_MS,
    RIDES_REFRESH_MS,
    stepRidePrice,
    type DriverRides,
    type MissingForRides,
    type RidePoint,
    type RideRequest,
    type RideStep,
} from '../utils/smayta-rides';
import { BigButton, Card, Field, HelpButton, smaytaErrorMessage } from '../components/SmaytaUi';

const tr = (key: string, vars?: Record<string, unknown>) => translate(`Smayta.rides.${key}`, vars);
const money = (amount: number, currency: string) => formatMoney(amount, currency.toUpperCase());
const place = (p: RidePoint) => `${p.address_1}, ${p.city}`;
const message = (err: unknown) => {
    const key = err instanceof SmaytaApiError ? rideErrorKey(err.code) : null;
    return key ? translate(key) : smaytaErrorMessage(err);
};
/** Adónde ir a arreglar lo que falta: el saldo se recarga en «Mi saldo» y lo demás está en el alta. */
const fixAt = (missing: MissingForRides) => (missing === 'saldo' ? 'SmaytaWallet' : 'SmaytaDriver');

/**
 * «Pasajeros» (Argelia, docs/modulos/pasajeros-go.md del repo de Smayta): el
 * taxi se conecta, contesta a los pasajeros cercanos y lleva el viaje. Él
 * presta el viaje y lo cobra; Smayta es la plataforma.
 */
const SmaytaRidesScreen = () => {
    const navigation = useNavigation<any>();
    const { currentPosition } = useLocation() as unknown as { currentPosition: (ask?: boolean) => Promise<unknown> };
    const [data, setData] = useState<DriverRides | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [prices, setPrices] = useState<Record<string, number>>({});
    const [code, setCode] = useState('');
    const online = useRef(false);
    const sentAt = useRef(0);
    const waiting = useRef<{ here: ReturnType<typeof positionOf>; at: number } | null>(null);
    // Cambia al salir de la pantalla: un GPS pedido antes ya no vale.
    const visit = useRef(0);
    const seen = useRef<Set<string> | null>(null);
    const flight = useRef(false);
    // Una respuesta vieja no pisa otra más nueva.
    const turn = useRef(0);
    // Con la red lenta, la consulta de cada poco espera a que acabe la anterior.
    const polling = useRef({ turn: 0, at: 0 });

    const show = useCallback((fresh: DriverRides) => {
        online.current = fresh.online;
        seen.current = fresh.online ? alertNewRides(seen.current, fresh.requests) : null;
        setData(fresh);
        setFailed(null);
    }, []);

    const load = useCallback(async () => {
        if (!getSmaytaToken()) return navigation.navigate('SmaytaAccount', { goal: 'rides' });
        const mine = ++turn.current;
        polling.current = { turn: mine, at: Date.now() };
        try {
            // Conectado, la posición se manda cada poco: con ella se sabe qué pasajeros están cerca.
            const due = online.current && Date.now() - sentAt.current > RIDES_POSITION_MS;
            if (due) {
                sentAt.current = Date.now();
                // El GPS puede tardar: se busca aparte y sale con la siguiente consulta.
                const now = visit.current;
                currentPosition().then((found: any) => {
                    if (now === visit.current) waiting.current = { here: positionOf(found), at: Date.parse(found?.timestamp) || Date.now() };
                });
            }
            // Si entretanto se ha desconectado, no se le vuelve a conectar (el servidor también lo mira).
            const last = waiting.current;
            const here = online.current && last && Date.now() - last.at <= MAX_POSITION_AGE_MS ? last.here : null;
            waiting.current = null;
            const fresh = here ? await smayta.ridesOnline(here, true) : await smayta.rides();
            if (mine === turn.current) show(fresh);
        } catch (err) {
            if (mine === turn.current) setFailed(message(err));
        } finally {
            if (polling.current.turn === mine) polling.current.turn = 0;
        }
    }, [navigation, show, currentPosition]);

    useFocusEffect(
        useCallback(() => {
            load();
            const timer = setInterval(() => {
                if (flight.current) return;
                // Una consulta que no vuelve nunca no deja la pantalla parada.
                if (polling.current.turn && Date.now() - polling.current.at < RIDES_GIVE_UP_MS) return;
                load();
            }, RIDES_REFRESH_MS);
            return () => {
                turn.current++;
                visit.current++;
                sentAt.current = 0;
                waiting.current = null;
                clearInterval(timer);
            };
        }, [load])
    );
    useEffect(() => setCode(''), [data?.ride?.id, data?.ride?.status]);

    const run = async (action: () => Promise<DriverRides | void>) => {
        if (flight.current) return;
        flight.current = true;
        turn.current++;
        setBusy(true);
        try {
            const fresh = await action();
            if (fresh) show(fresh);
        } catch (err) {
            toast.error(message(err));
        } finally {
            flight.current = false;
            setBusy(false);
            load();
        }
    };

    const connect = () =>
        run(async () => {
            const here = positionOf(await currentPosition(true));
            if (!here) {
                toast.error(tr('noPosition'));
                return;
            }
            sentAt.current = Date.now();
            return smayta.ridesOnline(here);
        });
    // Cambiar de perfil lo revisa Smayta y pide la licencia: se avisa antes.
    const beTaxi = () =>
        Alert.alert(tr('taxiTitle'), tr('taxiText'), [
            { text: tr('back'), style: 'cancel' },
            {
                text: tr('taxiYes'),
                onPress: () =>
                    run(async () => {
                        await smayta.saveTransportista({ work_profile: 'dz_taxi' });
                        navigation.navigate('SmaytaDriver');
                    }),
            },
        ]);
    const step = (id: string, next: RideStep) =>
        run(async () => {
            await smayta.rideStep(id, next);
        });
    const cancel = (id: string) =>
        Alert.alert(tr('cancelTitle'), tr('cancelText'), [
            { text: tr('keep'), style: 'cancel' },
            { text: tr('cancelYes'), style: 'destructive', onPress: () => step(id, { step: 'cancel' }) },
        ]);

    if (!data) {
        return (
            <YStack flex={1} alignItems='center' justifyContent='center' p='$4' space='$4'>
                {failed ? (
                    <>
                        <Text color='$textPrimary'>{failed}</Text>
                        <BigButton tone='info' title={tr('retry')} onPress={load} />
                    </>
                ) : (
                    <Spinner />
                )}
            </YStack>
        );
    }

    const titled = (title: string, help: string) => (
        <XStack alignItems='center' space='$2'>
            <Text color='$textPrimary' fontSize='$5' fontWeight='bold' flexShrink={1}>
                {title}
            </Text>
            <HelpButton about={title}>{help}</HelpButton>
        </XStack>
    );
    const way = (r: { from: RidePoint; to: RidePoint; people: number; note: string | null; km: number; minutes: number }) => (
        <YStack space='$1'>
            <Text color='$textPrimary'>{tr('from', { place: place(r.from) })}</Text>
            <Text color='$textPrimary'>{tr('to', { place: place(r.to) })}</Text>
            <Text color='$textSecondary'>{tr('trip', { km: r.km, minutes: r.minutes, people: r.people })}</Text>
            {!!r.note && <Text color='$textSecondary'>{tr('note', { note: r.note })}</Text>}
        </YStack>
    );

    const ride = data.ride;
    const request = (r: RideRequest) => {
        const price = prices[r.id] ?? r.my_offer?.price ?? r.price;
        const change = (delta: number) => setPrices((all) => ({ ...all, [r.id]: stepRidePrice(price, delta, r) }));
        const key = (label: string, name: string, off: boolean, delta: number) => (
            <Text
                accessibilityRole='button'
                accessibilityLabel={name}
                onPress={off || busy ? undefined : () => change(delta)}
                opacity={off || busy ? 0.4 : 1}
                color='$textPrimary'
                fontSize='$8'
                width={48}
                height={48}
                lineHeight={46}
                textAlign='center'
                borderWidth={1}
                borderColor='$borderColor'
                borderRadius={24}
            >
                {label}
            </Text>
        );
        return (
            <Card key={r.id} tone={r.my_offer ? 'success' : undefined}>
                <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                    {r.passenger}
                </Text>
                <Text color='$textSecondary'>{tr('pickup', { km: r.pickup_km, minutes: r.pickup_minutes })}</Text>
                {way(r)}
                <Text color='$textPrimary'>{tr('offers', { price: money(r.price, r.currency_code) })}</Text>
                {titled(tr('yourPrice'), tr('yourPriceHelp', { max: money(r.max_price, r.currency_code) }))}
                <XStack alignItems='center' space='$3'>
                    {key('−', tr('less'), price <= r.price, -1)}
                    <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                        {money(price, r.currency_code)}
                    </Text>
                    {key('+', tr('more'), price >= r.max_price, 1)}
                </XStack>
                {r.my_offer ? (
                    <>
                        <Text color='$successText'>{tr('sent', { price: money(r.my_offer.price, r.currency_code) })}</Text>
                        {price !== r.my_offer.price && <BigButton title={tr('changeOffer')} loading={busy} onPress={() => run(() => smayta.offerRide(r.id, price))} />}
                        <BigButton tone='info' title={tr('withdraw')} disabled={busy} onPress={() => run(() => smayta.withdrawRideOffer(r.id))} />
                    </>
                ) : (
                    <BigButton
                        title={price === r.price ? tr('accept', { price: money(price, r.currency_code) }) : tr('offer', { price: money(price, r.currency_code) })}
                        loading={busy}
                        onPress={() => run(() => smayta.offerRide(r.id, price))}
                    />
                )}
            </Card>
        );
    };

    let body: React.ReactNode;
    if (ride) {
        const target = ride.status === 'en_curso' ? ride.to : ride.from;
        body = (
            <Card tone='info'>
                <Text color='$infoText' fontSize='$7' fontWeight='bold'>
                    {tr(`status.${ride.status}`, { passenger: ride.passenger })}
                </Text>
                {way(ride)}
                <Text color='$textPrimary' fontSize='$8' fontWeight='bold'>
                    {money(ride.price, ride.currency_code)}
                </Text>
                <Text color='$textSecondary'>{tr('cash', { commission: money(ride.commission ?? 0, ride.currency_code) })}</Text>
                <BigButton tone='info' title={tr('navigate')} onPress={() => navigateTo([target.lat, target.lng])} />
                {!!ride.phone && (
                    <BigButton
                        tone='info'
                        title={tr('call', { passenger: ride.passenger })}
                        onPress={() => Linking.openURL(`tel:${ride.phone!.replace(/[^\d+]/g, '')}`).catch(() => undefined)}
                    />
                )}
                {ride.status === 'acordado' && <BigButton title={tr('arrived')} loading={busy} onPress={() => step(ride.id, { step: 'arrived' })} />}
                {ride.status === 'llegado' && (
                    <>
                        {titled(tr('code'), tr('codeHelp'))}
                        <Field label={tr('codeLabel')} value={code} onChangeText={(v: string) => setCode(v.replace(/\D/g, '').slice(0, 4))} keyboardType='number-pad' maxLength={4} />
                        <BigButton title={tr('start')} loading={busy} disabled={code.length !== 4} onPress={() => step(ride.id, { step: 'start', code })} />
                    </>
                )}
                {ride.status === 'en_curso' && (
                    <BigButton title={tr('finish', { price: money(ride.price, ride.currency_code) })} loading={busy} onPress={() => step(ride.id, { step: 'finish' })} />
                )}
                {ride.status !== 'en_curso' && <BigButton tone='error' title={tr('cancel')} disabled={busy} onPress={() => cancel(ride.id)} />}
            </Card>
        );
    } else if (!data.enabled) {
        body = <Text color='$textPrimary'>{tr('closed')}</Text>;
    } else if (data.missing.length) {
        body = (
            <Card tone='warning'>
                <Text color='$warningText' fontWeight='bold'>
                    {tr('missingTitle')}
                </Text>
                {data.missing.map((m) => (
                    <Text key={m} color='$warningText'>
                        {tr(`missing.${m}`)}
                    </Text>
                ))}
                {data.missing.includes('perfil') ? (
                    <BigButton tone='info' title={tr('taxi')} loading={busy} onPress={beTaxi} />
                ) : (
                    <BigButton tone='info' title={tr(data.missing[0] === 'saldo' ? 'openWallet' : 'openDriver')} onPress={() => navigation.navigate(fixAt(data.missing[0]))} />
                )}
            </Card>
        );
    } else if (!data.online) {
        body = (
            <>
                {titled(tr('offlineTitle'), tr('onlineHelp'))}
                <Text color='$textSecondary'>{tr('offlineText')}</Text>
                <BigButton title={tr('connect')} loading={busy} onPress={connect} />
            </>
        );
    } else {
        body = (
            <>
                {titled(tr('onlineTitle'), tr('onlineHelp'))}
                {data.requests.length ? data.requests.map(request) : <Text color='$textSecondary'>{tr('empty')}</Text>}
                <BigButton tone='error' title={tr('disconnect')} disabled={busy} onPress={() => run(() => smayta.ridesOnline(null))} />
            </>
        );
    }

    return (
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps='handled' refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
            <YStack p='$4' space='$4'>
                {!!failed && <Text color='$errorText'>{failed}</Text>}
                {body}
                <Text color='$textSecondary' fontSize='$3'>
                    {tr('legal')}
                </Text>
            </YStack>
        </ScrollView>
    );
};

export default SmaytaRidesScreen;
