import React, { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Spinner, Text, XStack, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { getSmaytaToken, smayta, type MyTrip } from '../utils/smayta-api';
import { formatMoney } from '../utils/smayta-order';
import { useBusyScreen } from '../utils/smayta-busy';
import { BigButton } from '../components/SmaytaUi';

/** Smayta hace la cuenta cuando Fleetbase le avisa de la entrega: puede tardar unos segundos (ms entre intentos). */
export const RETRY_MS = [0, 1500, 3000, 5000, 8000, 12000];

/** Una parada: el nombre encima y la dirección debajo, que puede ser larga. */
const Stop = ({ label, address }: { label: string; address: string }) => (
    <YStack>
        <Text color='$textSecondary' fontSize='$4'>
            {label}
        </Text>
        <Text color='$textPrimary' fontSize='$5'>
            {address}
        </Text>
    </YStack>
);

const Row = ({ label, value }: { label: string; value: string }) => (
    <XStack justifyContent='space-between' space='$3'>
        <Text color='$textSecondary' fontSize='$5' flex={1}>
            {label}
        </Text>
        <Text color='$textPrimary' fontSize='$5'>
            {value}
        </Text>
    </XStack>
);

/** SmaytaGo: al terminar un viaje, lo que gana limpio y de dónde sale. */
const SmaytaTripEndScreen = ({ route }) => {
    const { orderId, pickup, dropoff }: { orderId: string; pickup?: string | null; dropoff?: string | null } = route.params ?? {};
    const navigation = useNavigation<any>();
    const [trip, setTrip] = useState<MyTrip | null>(null);
    const [waiting, setWaiting] = useState(true);
    useBusyScreen('trip-end');

    useEffect(() => {
        let alive = true;
        let timer: ReturnType<typeof setTimeout>;
        const attempt = async (n: number) => {
            let found: MyTrip | null = null;
            let retry = true;
            try {
                found = await smayta.miViaje(orderId);
                // null: sin cuenta de Smayta no hay nada que esperar; con ella, puede que el servidor aún no lo tenga.
                retry = found ? !found.earnings && !found.company : !!getSmaytaToken();
            } catch {
                retry = true;
            }
            if (!alive) return;
            if (found) setTrip(found);
            if (retry && n + 1 < RETRY_MS.length) timer = setTimeout(() => attempt(n + 1), RETRY_MS[n + 1]);
            else setWaiting(false);
        };
        attempt(0);
        return () => {
            alive = false;
            clearTimeout(timer);
        };
    }, [orderId]);

    const money = (amount: number) => formatMoney(amount, String(trip?.currency_code ?? 'EUR').toUpperCase());
    const earnings = trip?.earnings;

    return (
        <ScrollView contentContainerStyle={{ padding: 16, flexGrow: 1 }}>
            <YStack gap='$4' flex={1} testID='trip-end'>
                {earnings ? (
                    <>
                        <YStack space='$1'>
                            <Text color='$textSecondary' fontSize='$5'>
                                {translate('Smayta.tripEnd.earned')}
                            </Text>
                            <Text color='$textPrimary' fontSize={44} fontWeight='bold' testID='trip-end-net'>
                                {money(earnings.net)}
                            </Text>
                        </YStack>
                        <YStack space='$2'>
                            {!!trip?.fare && trip.fare.taxes > 0 && (
                                <>
                                    <Row label={translate('Smayta.tripEnd.fare')} value={money(trip.fare.total)} />
                                    <Row label={translate('Smayta.tripEnd.taxes')} value={money(-trip.fare.taxes)} />
                                </>
                            )}
                            <Row label={translate('Smayta.tripEnd.price')} value={money(earnings.price)} />
                            <Row label={translate('Smayta.tripEnd.commission')} value={money(-earnings.commission)} />
                        </YStack>
                        {(trip?.payment === 'online' || trip?.payment === 'store') && (
                            <Text color='$textPrimary' fontSize='$4'>
                                {translate(trip.payment === 'store' ? 'Smayta.tripEnd.paidStore' : 'Smayta.tripEnd.paidOnline')}
                            </Text>
                        )}
                        {trip?.cash && (
                            <Text color='$textPrimary' fontSize='$4'>
                                {translate(trip.cash.prepaid ? 'Smayta.tripEnd.cashPrepaid' : 'Smayta.tripEnd.cashOwed', {
                                    collected: money(trip.cash.collected),
                                    smayta: money(trip.cash.smayta),
                                })}
                            </Text>
                        )}
                    </>
                ) : waiting ? (
                    <XStack space='$3' alignItems='center'>
                        <Spinner color='$textSecondary' />
                        <Text color='$textSecondary' fontSize='$5' flex={1}>
                            {translate('Smayta.tripEnd.loading')}
                        </Text>
                    </XStack>
                ) : (
                    <Text color='$textPrimary' fontSize='$5'>
                        {translate(trip?.company ? 'Smayta.tripEnd.company' : getSmaytaToken() ? 'Smayta.tripEnd.later' : 'Smayta.tripEnd.noAccount')}
                    </Text>
                )}
                {(!!pickup || !!dropoff) && (
                    <YStack space='$3'>
                        {!!pickup && <Stop label={translate('Smayta.offer.pickup')} address={pickup} />}
                        {!!dropoff && <Stop label={translate('Smayta.offer.dropoff')} address={dropoff} />}
                    </YStack>
                )}
                <YStack flex={1} />
                <BigButton title={translate('Smayta.tripEnd.done')} onPress={() => navigation.popToTop()} />
            </YStack>
        </ScrollView>
    );
};

export default SmaytaTripEndScreen;
