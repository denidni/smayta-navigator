import React, { useCallback, useState } from 'react';
import { Pressable } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Text, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { getSmaytaToken, smayta, type MyCash } from '../utils/smayta-api';
import { formatMoney } from '../utils/smayta-order';
import { prepaidStatus } from '../utils/smayta-prepaid';

const REFRESH_MS = 60 * 1000;

/**
 * SmaytaGo: con poco saldo o efectivo sin ingresar no llegan viajes aunque
 * esté conectado. Lo dice en las primeras pantallas y lleva a «Mi saldo». Quien
 * ha entrado solo con el teléfono no tiene abierta la cuenta de Smayta, y sin
 * ella no se sabe su saldo: se le pide abrirla.
 */
const SmaytaNoTripsNotice = () => {
    const navigation = useNavigation<any>();
    const [cash, setCash] = useState<MyCash | null>(null);
    const [signedIn, setSignedIn] = useState(() => !!getSmaytaToken());

    useFocusEffect(
        useCallback(() => {
            let alive = true;
            const load = async () => {
                const hasAccount = !!getSmaytaToken();
                setSignedIn(hasAccount);
                if (!hasAccount) return setCash(null);
                try {
                    const next = await smayta.efectivo();
                    if (alive) setCash(next);
                } catch {
                    // Sin red: se queda lo último que se supo.
                }
            };
            load();
            const interval = setInterval(load, REFRESH_MS);
            return () => {
                alive = false;
                clearInterval(interval);
            };
        }, [])
    );

    const { prepaid, owed, noTrips, missing } = prepaidStatus(cash);
    // `blocked` también es cierto con un viaje en efectivo en marcha: entonces no hay nada que avisar.
    const cashToDeposit = !!cash?.blocked && (cash.deposits ?? []).some((d) => d.status === 'pending' || d.status === 'review');
    if (signedIn && !noTrips && !cashToDeposit) return null;

    const money = (amount: number) => formatMoney(amount, (prepaid?.currency_code ?? 'eur').toUpperCase());
    const blockedText = noTrips
        ? translate(owed > 0 ? 'Smayta.prepaid.owed' : 'Smayta.prepaid.blocked', { owed: money(owed), missing: money(missing) })
        : translate('Smayta.cash.blocked');

    return (
        <Pressable accessibilityRole='button' onPress={() => navigation.navigate(signedIn ? 'SmaytaWallet' : 'SmaytaAccount')}>
            <YStack bg={signedIn ? '$error' : '$info'} borderWidth={1} borderColor={signedIn ? '$errorBorder' : '$infoBorder'} borderRadius='$4' p='$3' space='$1'>
                <Text color={signedIn ? '$errorText' : '$infoText'} fontWeight='bold'>
                    {signedIn ? blockedText : translate('Smayta.prepaid.signIn')}
                </Text>
                <Text color={signedIn ? '$errorText' : '$infoText'} textDecorationLine='underline'>
                    {translate(signedIn ? 'Smayta.prepaid.open' : 'Smayta.prepaid.signInOpen')}
                </Text>
            </YStack>
        </Pressable>
    );
};

export default SmaytaNoTripsNotice;
