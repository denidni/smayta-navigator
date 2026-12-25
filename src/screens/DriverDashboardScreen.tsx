import { useCallback, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Text, YStack, XStack } from 'tamagui';
import { useAuth } from '../contexts/AuthContext';
import { useLocation } from '../contexts/LocationContext';
import { useOrderManager } from '../contexts/OrderManagerContext';
import { translate } from '../utils/localize';
import { getSmaytaToken, smayta, SmaytaApiError, type MyIncome } from '../utils/smayta-api';
import { incomeMoney, kmText, minutesText, todayIn } from '../utils/smayta-income';
import { useRefreshOnReturn } from '../hooks/use-refresh-on-return';
import { BigButton } from '../components/SmaytaUi';
import Amount from '../components/Amount';
import AmountsToggle from '../components/AmountsToggle';

const t = (key: string) => translate(`DriverDashboardScreen.${key}`);

const Heading = ({ children }: { children: string }) => (
    <Text color='$textPrimary' fontSize='$6' fontWeight='bold' accessibilityRole='header'>
        {children}
    </Text>
);

const Row = ({ label, value }: { label: string; value: string }) => (
    <XStack justifyContent='space-between' gap='$3' accessible>
        <Text color='$textSecondary' fontSize='$4'>
            {label}
        </Text>
        <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
            {value}
        </Text>
    </XStack>
);

/** Inicio del conductor: si le llegan viajes, los que tiene en curso y lo que lleva hoy. */
const DriverDashboardScreen = () => {
    const navigation = useNavigation<any>();
    const { isOnline } = useAuth();
    const { isTracking } = useLocation();
    const { allActiveOrders } = useOrderManager();
    const [signedIn, setSignedIn] = useState(!!getSmaytaToken());
    const [loaded, setLoaded] = useState<{ session: string; income: MyIncome | null } | null>(null);
    /** Lo de otra cuenta que entró antes no se enseña. */
    const today = loaded && loaded.session === getSmaytaToken() ? loaded.income : null;
    const [failed, setFailed] = useState(false);
    const [loading, setLoading] = useState(false);

    const asked = useRef(0);

    const load = useCallback(() => {
        const turn = ++asked.current;
        const session = getSmaytaToken();
        setSignedIn(!!session);
        if (!session) {
            setLoaded(null);
            setFailed(false);
            setLoading(false);
            return;
        }
        setLoading(true);
        smayta
            .ingresos('day')
            .then((income) => {
                if (turn !== asked.current) return;
                setLoading(false);
                setLoaded({ session, income });
                setFailed(false);
            })
            .catch((err) => {
                if (turn !== asked.current) return;
                setLoading(false);
                setSignedIn(!!getSmaytaToken());
                // Las cifras de antes pueden ser de ayer: mejor decir que no se han podido cargar.
                setLoaded(null);
                // Un servidor que aún no tiene los ingresos no es un fallo del conductor.
                setFailed(!(err instanceof SmaytaApiError && [401, 404].includes(err.status)));
            });
    }, []);

    useFocusEffect(
        useCallback(() => {
            load();
            return () => {
                asked.current++;
            };
        }, [load])
    );
    useRefreshOnReturn(load, () => !!today && today.to !== todayIn(today.country));

    const settled = today ? today.trips_count - today.pending_count : 0;
    const final = settled > 0 && today?.estimated_count === 0 && today?.pending_count === 0;

    return (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
            <YStack space='$6'>
                <YStack space='$1' accessible accessibilityLiveRegion='polite' testID='driver-status'>
                    <Text color={isOnline && isTracking ? '$successBorder' : '$textPrimary'} fontSize='$6' fontWeight='bold'>
                        {t(isOnline ? 'online' : 'offline')}
                    </Text>
                    <Text color='$textPrimary' fontSize='$4'>
                        {t(!isOnline ? 'offlineHint' : isTracking ? 'onlineHint' : 'noGps')}
                    </Text>
                </YStack>

                <YStack space='$3'>
                    <Row label={t('activeOrders')} value={String(allActiveOrders.length)} />
                    {allActiveOrders.length > 0 && <BigButton title={t('seeOrders')} onPress={() => navigation.navigate('DriverTaskTab', { screen: 'DriverOrderManagement' })} />}
                </YStack>

                <BigButton tone='info' title={translate('Smayta.titles.safety')} onPress={() => navigation.navigate('SmaytaSafety')} />

                <YStack space='$3' testID='driver-today'>
                    <XStack justifyContent='space-between' alignItems='center'>
                        <Heading>{t('today')}</Heading>
                        {!!today && !today.company && <AmountsToggle />}
                    </XStack>
                    {today && (
                        <>
                            {!today.company && (
                                <YStack accessible>
                                    <Text color='$textSecondary' fontSize='$4'>
                                        {translate(`Smayta.income.${final ? 'final' : 'estimated'}`)}
                                    </Text>
                                    <Amount value={incomeMoney(today.totals.net, today.currency_code)} fontSize={40} fontWeight='bold' adjustsFontSizeToFit numberOfLines={1} />
                                </YStack>
                            )}
                            {today.pending_count > 0 && !today.company && (
                                <Text color='$textPrimary' fontSize='$4'>
                                    {translate('Smayta.income.pending', { count: today.pending_count })}
                                </Text>
                            )}
                            <Row label={translate('Smayta.income.trips')} value={String(today.trips_count)} />
                            <Row label={translate('Smayta.income.km')} value={kmText(today.km.total)} />
                            <Row label={translate('Smayta.income.time')} value={minutesText(today.minutes.total)} />
                        </>
                    )}
                    {loading && !today && (
                        <Text color='$textSecondary' fontSize='$4' accessibilityLiveRegion='polite' testID='today-loading'>
                            {translate('common.loading')}
                        </Text>
                    )}
                    {failed && !loading && (
                        <Text color='$textPrimary' fontSize='$4'>
                            {t('incomeError')}
                        </Text>
                    )}
                    {!signedIn && (
                        <Text color='$textPrimary' fontSize='$4'>
                            {t('loginForIncome')}
                        </Text>
                    )}
                    <BigButton tone='info' title={t('seeIncome')} onPress={() => navigation.navigate('SmaytaIncome')} />
                </YStack>
            </YStack>
        </ScrollView>
    );
};

export default DriverDashboardScreen;
