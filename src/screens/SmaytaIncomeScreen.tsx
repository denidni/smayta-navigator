import React, { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Spinner, Text, XStack, YStack, useTheme } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faChevronLeft, faChevronRight } from '@fortawesome/free-solid-svg-icons';
import { translate } from '../utils/localize';
import { getSmaytaToken, smayta, SmaytaApiError, type IncomePeriod, type IncomeTrip, type MyIncome } from '../utils/smayta-api';
import { dateTimeAt, emptyKey, incomeMoney, kmText, minutesText, periodTitle, routeText, shortDay, taxesLabel, timeAt, todayIn } from '../utils/smayta-income';
import { useRefreshOnReturn } from '../hooks/use-refresh-on-return';
import { BigButton, smaytaErrorMessage } from '../components/SmaytaUi';
import Amount from '../components/Amount';
import AmountsToggle from '../components/AmountsToggle';

const PERIODS: IncomePeriod[] = ['day', 'week', 'month'];
const t = (key: string, vars?: object) => translate(`Smayta.income.${key}`, vars);

const Heading = ({ children }: { children: string }) => (
    <Text color='$textPrimary' fontSize='$6' fontWeight='bold' accessibilityRole='header'>
        {children}
    </Text>
);

const Line = ({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) => (
    <XStack justifyContent='space-between' alignItems='center' gap='$3' py='$2'>
        <Text color={strong ? '$textPrimary' : '$textSecondary'} fontSize='$4' fontWeight={strong ? 'bold' : 'normal'} flex={1}>
            {label}
        </Text>
        <Amount value={value} fontSize='$4' fontWeight={strong ? 'bold' : 'normal'} />
    </XStack>
);

const Stat = ({ label, value }: { label: string; value: string }) => (
    <YStack flex={1} accessible>
        <Text color='$textSecondary' fontSize='$4'>
            {label}
        </Text>
        <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
            {value}
        </Text>
    </YStack>
);

const Arrow = ({ icon, label, onPress, disabled = false }) => {
    const theme = useTheme();
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityRole='button'
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 }}
        >
            <FontAwesomeIcon icon={icon} size={18} color={theme.textPrimary?.val} />
        </Pressable>
    );
};

/**
 * «Ingresos»: lo que lleva hecho el conductor en un día, una semana o un mes.
 * La tarifa, la comisión, los impuestos y lo que le queda van siempre por
 * separado, y lo que le queda es una estimación hasta que Smayta lo liquida.
 */
const SmaytaIncomeScreen = () => {
    const navigation = useNavigation<any>();
    const [view, setView] = useState<{ period: IncomePeriod; date: string | null }>({ period: 'day', date: null });
    const [loaded, setLoaded] = useState<{ session: string; income: MyIncome | null } | null>(null);
    /** undefined: cargando la primera vez; null: no es conductor. Lo de otra cuenta que entró antes no se enseña. */
    const income = loaded && loaded.session === getSmaytaToken() ? loaded.income : undefined;
    const [error, setError] = useState<unknown>(null);
    const [loading, setLoading] = useState(false);
    const [signedIn, setSignedIn] = useState(true);
    const asked = useRef(0);

    const load = useCallback(async () => {
        const turn = ++asked.current;
        const session = getSmaytaToken();
        setSignedIn(!!session);
        if (!session) return;
        setLoading(true);
        try {
            const next = await smayta.ingresos(view.period, view.date);
            // Si ha cambiado de periodo mientras tanto, esta respuesta ya no es la que mira.
            if (turn !== asked.current) return;
            setLoaded({ session, income: next });
            setError(null);
        } catch (err) {
            if (turn !== asked.current) return;
            setSignedIn(!!getSmaytaToken());
            setError(err);
        } finally {
            if (turn === asked.current) setLoading(false);
        }
    }, [view]);

    useFocusEffect(
        useCallback(() => {
            load();
            return () => {
                asked.current++;
            };
        }, [load])
    );

    // Ha terminado el periodo que se veía como el último: el actual pasa al nuevo y uno elegido por fecha solo gana la flecha «siguiente».
    useRefreshOnReturn(load, () => !!income && income.next === null && todayIn(income.country) > income.to);

    // Lo de antes no se deja debajo de otro periodo: serían cifras de otra fecha.
    const go = (period: IncomePeriod, date: string | null) => {
        if (period === view.period && date === view.date) return;
        setLoaded(null);
        setError(null);
        setView({ period, date });
    };

    if (!signedIn) {
        return (
            <YStack flex={1} p='$4' space='$4'>
                <Text color='$textPrimary' fontSize='$5'>
                    {t('loginText')}
                </Text>
                <BigButton title={t('login')} onPress={() => navigation.navigate('SmaytaAccount', { goal: 'income' })} />
            </YStack>
        );
    }

    const refresh = <RefreshControl refreshing={loading && income !== undefined} onRefresh={load} />;
    const message = (text: string) => (
        <Text color='$textPrimary' fontSize='$5'>
            {text}
        </Text>
    );

    const failed = () => {
        const old = error instanceof SmaytaApiError && error.status === 404;
        return (
            <YStack space='$3' testID='income-error' accessibilityLiveRegion='polite'>
                {old ? (
                    message(t('unavailable'))
                ) : (
                    <YStack gap='$3'>
                        <Heading>{t('errorTitle')}</Heading>
                        {message(smaytaErrorMessage(error))}
                        <BigButton tone='info' title={t('retry')} onPress={load} loading={loading} />
                    </YStack>
                )}
            </YStack>
        );
    };

    const content = (data: MyIncome) => {
        const money = (amount: number) => incomeMoney(amount, data.currency_code);
        const settled = data.trips_count - data.pending_count;
        // Sin ningún viaje por liquidar ni por calcular, ya no es una estimación.
        const final = settled > 0 && data.estimated_count === 0 && data.pending_count === 0;
        const receipt = (trip: IncomeTrip) => navigation.navigate('SmaytaReceipt', { trip, country: data.country, currency: data.currency_code });
        return (
            <YStack space='$5'>
                {data.company ? (
                    message(t('company'))
                ) : (
                    <YStack>
                        <YStack accessible>
                            <Text color='$textSecondary' fontSize='$4'>
                                {t(final ? 'final' : 'estimated')}
                            </Text>
                            <Amount value={money(data.totals.net)} fontSize={40} fontWeight='bold' testID='income-net' adjustsFontSizeToFit numberOfLines={1} />
                            {data.trips_count > 0 && (
                                <Text color='$textSecondary' fontSize='$4'>
                                    {t(final ? 'finalHint' : 'estimatedHint')}
                                </Text>
                            )}
                        </YStack>
                        {data.pending_count > 0 && (
                            <Text color='$textPrimary' fontSize='$4' fontWeight='bold' mt='$2'>
                                {t('pending', { count: data.pending_count })}
                            </Text>
                        )}
                        {settled > 0 && (
                            <YStack mt='$3'>
                                <Line label={t('price')} value={money(data.totals.price)} />
                                <Line label={t('commission')} value={money(0 - data.totals.commission)} />
                                {data.totals.withheld !== 0 && <Line label={t('withheld')} value={money(0 - data.totals.withheld)} />}
                                {data.totals.charge !== 0 && <Line label={t('charge')} value={money(0 - data.totals.charge)} />}
                                <YStack borderTopWidth={1} borderColor='$borderColorWithShadow'>
                                    <Line label={t('net')} value={money(data.totals.net)} strong />
                                </YStack>
                                <YStack borderTopWidth={1} borderColor='$borderColorWithShadow'>
                                    <Line label={taxesLabel(data.country)} value={money(data.totals.taxes)} />
                                    <Text color='$textSecondary' fontSize='$4'>
                                        {t('taxesHint')}
                                    </Text>
                                </YStack>
                            </YStack>
                        )}
                    </YStack>
                )}

                {data.trips_count > 0 && (
                    <YStack space='$2'>
                        <XStack gap='$3'>
                            <Stat label={t('trips')} value={String(data.trips_count)} />
                            <Stat label={t('km')} value={kmText(data.km.total)} />
                            <Stat label={t('time')} value={minutesText(data.minutes.total)} />
                        </XStack>
                        <Text color='$textSecondary' fontSize='$4'>
                            {t('kmHint')}
                            {data.km.missing + data.minutes.missing > 0 ? ` ${t('missing')}` : ''}
                        </Text>
                    </YStack>
                )}

                {data.trips_count === 0 ? (
                    message(translate(emptyKey(data.period)))
                ) : data.period === 'day' ? (
                    <YStack>
                        <Heading>{t('trips')}</Heading>
                        {data.trips.map((trip) => (
                            <Pressable key={trip.id} onPress={() => receipt(trip)} accessibilityRole='button' accessibilityHint={t('openReceipt')} testID={`trip-${trip.id}`}>
                                <XStack justifyContent='space-between' alignItems='center' gap='$3' py='$3' borderBottomWidth={1} borderColor='$borderColor'>
                                    <YStack flex={1}>
                                        <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
                                            {routeText(trip)}
                                        </Text>
                                        <Text color='$textSecondary' fontSize='$4'>
                                            {[timeAt(trip.delivered_at, data.country), t(trip.payment)].join(' · ')}
                                        </Text>
                                    </YStack>
                                    <YStack alignItems='flex-end'>
                                        {trip.earnings && <Amount value={money(trip.earnings.net)} fontSize='$4' fontWeight='bold' />}
                                        {!trip.company && (
                                            <Text color='$textSecondary' fontSize='$4'>
                                                {t(`status.${trip.status}`)}
                                            </Text>
                                        )}
                                    </YStack>
                                </XStack>
                            </Pressable>
                        ))}
                        {data.trips_more && (
                            <Text color='$textPrimary' fontSize='$4' py='$3' testID='trips-more'>
                                {t('tripsMore', { shown: data.trips.length, total: data.trips_count })}
                            </Text>
                        )}
                    </YStack>
                ) : (
                    <YStack>
                        <Heading>{t('days')}</Heading>
                        {data.days
                            .filter((d) => d.trips > 0)
                            .reverse()
                            .map((d) => (
                                <Pressable key={d.day} onPress={() => go('day', d.day)} accessibilityRole='button' testID={`day-${d.day}`}>
                                    <XStack justifyContent='space-between' alignItems='center' gap='$3' py='$3' borderBottomWidth={1} borderColor='$borderColor'>
                                        <YStack flex={1}>
                                            <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
                                                {shortDay(d.day)}
                                            </Text>
                                            <Text color='$textSecondary' fontSize='$4'>
                                                {t('dayTrips', { count: d.trips })}
                                            </Text>
                                        </YStack>
                                        {!data.company && <Amount value={money(d.net)} fontSize='$4' fontWeight='bold' />}
                                    </XStack>
                                </Pressable>
                            ))}
                    </YStack>
                )}

                {!data.company && (
                    <YStack>
                        <Heading>{t('transactions')}</Heading>
                        {data.transactions.length === 0 && (
                            <Text color='$textSecondary' fontSize='$4' py='$2'>
                                {t('noTransactions')}
                            </Text>
                        )}
                        {data.transactions.map((m) => (
                            <XStack key={m.id} justifyContent='space-between' alignItems='center' gap='$3' py='$3' borderBottomWidth={1} borderColor='$borderColor' accessible>
                                <YStack flex={1}>
                                    <Text color='$textPrimary' fontSize='$4'>
                                        {t(`kind.${m.kind}`)}
                                    </Text>
                                    <Text color='$textSecondary' fontSize='$4'>
                                        {dateTimeAt(m.at, data.country)}
                                    </Text>
                                </YStack>
                                <Amount value={money(m.amount)} fontSize='$4' fontWeight='bold' />
                            </XStack>
                        ))}
                    </YStack>
                )}
            </YStack>
        );
    };

    return (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }} refreshControl={refresh}>
            <YStack space='$4'>
                {income !== null && (
                    <XStack bg='$surface' borderRadius='$4' p='$1' accessibilityRole='tablist'>
                        {PERIODS.map((period) => {
                            const selected = view.period === period;
                            return (
                                <Pressable
                                    key={period}
                                    onPress={() => go(period, view.date)}
                                    accessibilityRole='tab'
                                    accessibilityState={{ selected }}
                                    testID={`period-${period}`}
                                    style={{ flex: 1 }}
                                >
                                    <YStack minHeight={48} alignItems='center' justifyContent='center' borderRadius='$3' bg={selected ? '$primary' : 'transparent'}>
                                        <Text color={selected ? '$white' : '$textPrimary'} fontSize='$4' fontWeight='bold'>
                                            {t(`period.${period}`)}
                                        </Text>
                                    </YStack>
                                </Pressable>
                            );
                        })}
                    </XStack>
                )}
                {income ? (
                    <>
                        <XStack alignItems='center' justifyContent='space-between'>
                            <Arrow icon={faChevronLeft} label={t('previous')} onPress={() => go(view.period, income.previous)} />
                            <Text color='$textPrimary' fontSize='$5' fontWeight='bold' textAlign='center' flex={1} accessibilityLiveRegion='polite' testID='income-period'>
                                {periodTitle(income)}
                            </Text>
                            <Arrow icon={faChevronRight} label={t('next')} onPress={() => income.next && go(view.period, income.next)} disabled={!income.next} />
                        </XStack>
                        {!income.company && (
                            <XStack justifyContent='flex-end'>
                                <AmountsToggle />
                            </XStack>
                        )}
                        {error ? failed() : null}
                        {content(income)}
                    </>
                ) : error ? (
                    failed()
                ) : income === null ? (
                    message(t('notDriver'))
                ) : (
                    <YStack py='$8' alignItems='center'>
                        <Spinner size='large' color='$textSecondary' accessibilityLabel={translate('common.loading')} />
                    </YStack>
                )}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaIncomeScreen;
