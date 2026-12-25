import React, { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Share } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Text, XStack, YStack, useTheme } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faChevronLeft, faChevronRight } from '@fortawesome/free-solid-svg-icons';
import { I18nManager } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useLocation } from '../contexts/LocationContext';
import { useOrderManager } from '../contexts/OrderManagerContext';
import useDriving from '../hooks/use-driving';
import { useRefreshOnReturn } from '../hooks/use-refresh-on-return';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { getSmaytaToken, smayta, SmaytaApiError, type MySafety } from '../utils/smayta-api';
import { appCountry, coordsText, dial, mapLink, MAX_CONTACTS, positionOf, textContact, useContacts } from '../utils/smayta-safety';
import { dateTimeAt, timeAt } from '../utils/smayta-income';
import { BigButton, smaytaErrorMessage } from '../components/SmaytaUi';
import EmergencyBar from '../components/EmergencyBar';

const t = (key: string, vars?: object) => translate(`Smayta.safety.${key}`, vars);

const Heading = ({ children }: { children: string }) => (
    <Text color='$textPrimary' fontSize='$6' fontWeight='bold' accessibilityRole='header'>
        {children}
    </Text>
);

const Body = ({ children, soft = false }: { children: React.ReactNode; soft?: boolean }) => (
    <Text color={soft ? '$textSecondary' : '$textPrimary'} fontSize='$4'>
        {children}
    </Text>
);

const LinkRow = ({ title, onPress, testID }: { title: string; onPress: () => void; testID?: string }) => {
    const theme = useTheme();
    return (
        <Pressable onPress={onPress} accessibilityRole='button' testID={testID}>
            <XStack minHeight={56} alignItems='center' justifyContent='space-between' gap='$3' borderBottomWidth={1} borderColor='$borderColor'>
                <Text color='$textPrimary' fontSize='$5' flex={1}>
                    {title}
                </Text>
                <FontAwesomeIcon icon={I18nManager.isRTL ? faChevronLeft : faChevronRight} size={16} color={theme.textSecondary?.val} />
            </XStack>
        </Pressable>
    );
};

const SmallButton = ({ title, label, onPress, testID }: { title: string; label: string; onPress: () => void; testID?: string }) => (
    <Pressable onPress={onPress} accessibilityRole='button' accessibilityLabel={label} testID={testID}>
        <YStack minHeight={48} minWidth={72} px='$3' alignItems='center' justifyContent='center' borderRadius='$4' borderWidth={1} borderColor='$infoBorder' bg='$info'>
            <Text color='$infoText' fontSize='$4' fontWeight='bold'>
                {title}
            </Text>
        </YStack>
    </Pressable>
);

const orderName = (order: any) => order?.getAttribute?.('tracking_number.tracking_number') || order?.id;

/**
 * «Seguridad»: lo que hace falta si algo va mal. Los teléfonos de emergencia y
 * los contactos funcionan sin internet y sin cuenta; compartir el viaje y
 * pedir ayuda a Smayta van con el viaje que tiene en curso.
 */
const SmaytaSafetyScreen = ({ route }: { route?: { params?: { order?: string } } }) => {
    const navigation = useNavigation<any>();
    const { driver } = useAuth() as any;
    const { location } = useLocation();
    const { allActiveOrders } = useOrderManager();
    const driving = useDriving();
    const contacts = useContacts(driver?.id ?? 'anon');
    const active: any[] = Array.isArray(allActiveOrders) ? allActiveOrders : [];
    const [picked, setPicked] = useState<string | null>(route?.params?.order ?? null);
    const orderId: string | null = picked ?? active[0]?.id ?? null;

    const [loaded, setLoaded] = useState<{ session: string; order: string | null; safety: MySafety } | null>(null);
    /** Solo lo de esta cuenta y del viaje elegido: lo de otra cuenta que entró antes o de otro viaje no se enseña. */
    const safety = loaded && loaded.session === getSmaytaToken() && loaded.order === orderId ? loaded.safety : null;
    const [error, setError] = useState<unknown>(null);
    const [signedIn, setSignedIn] = useState(!!getSmaytaToken());
    const [loading, setLoading] = useState(false);
    const [sharing, setSharing] = useState(false);
    const asked = useRef(0);

    const load = useCallback(async () => {
        const turn = ++asked.current;
        const session = getSmaytaToken();
        setSignedIn(!!session);
        if (!session) return setLoaded(null);
        setLoading(true);
        try {
            const next = await smayta.seguridad(orderId);
            if (turn !== asked.current) return;
            setLoaded({ session, order: orderId, safety: next });
            setError(null);
        } catch (err) {
            if (turn !== asked.current) return;
            setSignedIn(!!getSmaytaToken());
            setError(err);
        } finally {
            if (turn === asked.current) setLoading(false);
        }
    }, [orderId]);
    // Compartir tarda: al acabar se recarga el viaje elegido entonces, no el de cuando se pulsó.
    const reload = useRef(load);
    reload.current = load;

    useFocusEffect(
        useCallback(() => {
            load();
            return () => {
                asked.current++;
            };
        }, [load])
    );
    useRefreshOnReturn(load);
    /** Lo de compartir que está en marcha. Al salir se abandona: ni abre ni avisa de nada, ni bloquea el botón al volver. */
    const running = useRef<object | null>(null);
    useFocusEffect(
        useCallback(
            () => () => {
                running.current = null;
                setSharing(false);
            },
            []
        )
    );

    const pick = (id: string) => {
        setPicked(id);
        // Tocar el que ya estaba no pide nada nuevo: lo cargado sigue valiendo.
        if (id === orderId) return;
        setLoaded(null);
        setError(null);
    };

    /** `valid` dice, tras esperar al servidor, si sigue en la pantalla y con la misma cuenta. */
    const run = async (action: (order: string, valid: () => boolean) => Promise<void>) => {
        if (!orderId || running.current) return;
        const mine = {};
        const session = getSmaytaToken();
        const valid = () => running.current === mine && getSmaytaToken() === session;
        running.current = mine;
        setSharing(true);
        try {
            await action(orderId, valid);
        } catch (err) {
            if (valid()) toast.error(smaytaErrorMessage(err));
        } finally {
            if (running.current === mine) {
                running.current = null;
                setSharing(false);
                // También si se ha cerrado la sesión: así la pantalla pide entrar.
                reload.current();
            }
        }
    };

    const share = () =>
        run(async (order, valid) => {
            const { url } = await smayta.compartirViaje(order);
            if (valid()) await Share.share({ message: t('shareMessage', { url }) });
        });

    const stop = () =>
        run(async (order, valid) => {
            await smayta.dejarDeCompartir(order);
            if (valid()) toast.success(t('shareStopped'));
        });

    const country = appCountry();
    const position = positionOf(location);
    const smsBody = () => (position ? t('smsHere', { url: mapLink(position) }) : t('smsHelp'));
    const trip = safety?.trip;
    // Un servidor que aún no tiene esta parte no es un fallo del conductor.
    const old = error instanceof SmaytaApiError && error.status === 404 && error.code !== 'driver_trip_not_found';

    const tripSection = () => {
        if (!signedIn) {
            return (
                <YStack gap='$3'>
                    <Body>{t('loginText')}</Body>
                    <BigButton tone='info' title={t('login')} onPress={() => navigation.navigate('SmaytaAccount', { goal: 'safety' })} />
                </YStack>
            );
        }
        if (error) {
            return (
                <YStack gap='$3' accessibilityLiveRegion='polite' testID='safety-error'>
                    <Body>{old ? t('unavailable') : smaytaErrorMessage(error)}</Body>
                    {!old && <BigButton tone='info' title={t('retry')} onPress={load} loading={loading} />}
                </YStack>
            );
        }
        if (!trip) return <Body soft>{t(loading ? 'loading' : 'noTrip')}</Body>;
        return (
            <YStack gap='$3'>
                <Body soft>{t('tripReference', { reference: trip.reference })}</Body>
                {trip.shareable ? (
                    <>
                        <Body>{trip.shared_until ? t('sharedUntil', { date: dateTimeAt(trip.shared_until, country) }) : t('shareHint')}</Body>
                        <BigButton title={t(trip.shared_until ? 'shareAgain' : 'share')} onPress={share} loading={sharing} />
                        {!!trip.shared_until && <BigButton tone='info' title={t('stopSharing')} onPress={stop} disabled={sharing} />}
                    </>
                ) : (
                    <Body soft>{t('notShareable')}</Body>
                )}
                {trip.steps.length > 0 && (
                    <YStack gap='$1' testID='trip-steps'>
                        <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
                            {t('steps')}
                        </Text>
                        {trip.steps.map((step) => (
                            <XStack key={`${step.at}-${step.state}`} justifyContent='space-between' gap='$3' accessible>
                                <Body>{t(`state.${step.state}`)}</Body>
                                <Body soft>{dateTimeAt(step.at, country)}</Body>
                            </XStack>
                        ))}
                    </YStack>
                )}
            </YStack>
        );
    };

    return (
        <YStack flex={1} bg='$background'>
            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={loading && !!safety} onRefresh={load} />}>
                <YStack gap='$6'>
                    {driving && (
                        <Text color='$textPrimary' fontSize='$5' fontWeight='bold' accessibilityLiveRegion='polite' testID='driving'>
                            {t('driving')}
                        </Text>
                    )}

                    <YStack gap='$3'>
                        <Heading>{t('contacts')}</Heading>
                        {contacts.length === 0 && <Body>{t('noContacts')}</Body>}
                        {contacts.map((contact) => (
                            <XStack key={contact.phone} alignItems='center' gap='$2'>
                                <Text color='$textPrimary' fontSize='$5' fontWeight='bold' flex={1} numberOfLines={2}>
                                    {contact.name}
                                </Text>
                                <SmallButton
                                    title={t('sms')}
                                    label={t('smsTo', { name: contact.name })}
                                    onPress={() => textContact(contact.phone, smsBody())}
                                    testID={`sms-${contact.phone}`}
                                />
                                <SmallButton title={t('call')} label={t('callTo', { name: contact.name })} onPress={() => dial(contact.phone)} testID={`call-${contact.phone}`} />
                            </XStack>
                        ))}
                        {contacts.length > 0 && <Body soft>{t('smsHint')}</Body>}
                        {!driving && (
                            <LinkRow
                                title={t(contacts.length === 0 ? 'addContact' : contacts.length < MAX_CONTACTS ? 'editContacts' : 'changeContacts')}
                                onPress={() => navigation.navigate('SmaytaContacts')}
                                testID='edit-contacts'
                            />
                        )}
                    </YStack>

                    <YStack gap='$3'>
                        <Heading>{t('trip')}</Heading>
                        {/* También si el elegido ya terminó y queda uno: no se cambia solo, pero se puede elegir. */}
                        {active.some((order) => order.id !== orderId) && (
                            <XStack flexWrap='wrap' gap='$2' accessibilityRole='radiogroup'>
                                {active.map((order) => {
                                    const selected = order.id === orderId;
                                    return (
                                        <Pressable
                                            key={order.id}
                                            onPress={() => pick(order.id)}
                                            accessibilityRole='radio'
                                            accessibilityState={{ checked: selected }}
                                            aria-checked={selected}
                                            testID={`trip-${order.id}`}
                                        >
                                            <YStack
                                                minHeight={48}
                                                px='$3'
                                                justifyContent='center'
                                                borderRadius='$4'
                                                borderWidth={1}
                                                borderColor={selected ? '$primary' : '$borderColor'}
                                                bg={selected ? '$primary' : '$background'}
                                            >
                                                <Text color={selected ? '$white' : '$textPrimary'} fontSize='$4' fontWeight='bold'>
                                                    {orderName(order)}
                                                </Text>
                                            </YStack>
                                        </Pressable>
                                    );
                                })}
                            </XStack>
                        )}
                        {tripSection()}
                    </YStack>

                    {signedIn && !old && (
                        <YStack gap='$3'>
                            <Heading>{t('help')}</Heading>
                            <Body>{t('helpHint')}</Body>
                            {!driving && (
                                <BigButton
                                    tone='info'
                                    title={t(trip ? 'askHelpTrip' : 'askHelp')}
                                    onPress={() => navigation.navigate('SmaytaHelp', { order: trip ? orderId : null, reference: trip?.reference ?? null })}
                                />
                            )}
                            {(safety?.help ?? []).map((help) => (
                                <YStack key={help.id} py='$2' borderBottomWidth={1} borderColor='$borderColor' testID={`help-${help.id}`}>
                                    <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
                                        {t(`kind.${help.kind}`)}
                                    </Text>
                                    {!!help.detail && <Body>{help.detail}</Body>}
                                    <Body soft>{dateTimeAt(help.created_at, country)}</Body>
                                    <Body>{help.answer ? t('answer', { answer: help.answer }) : t('waiting')}</Body>
                                </YStack>
                            ))}
                        </YStack>
                    )}

                    <YStack gap='$2'>
                        <Heading>{t('position')}</Heading>
                        {position ? (
                            <>
                                <Text color='$textPrimary' fontSize='$5' fontWeight='bold' selectable style={{ writingDirection: 'ltr' }}>
                                    {coordsText(position)}
                                </Text>
                                <Body soft>{position.at ? t('positionAt', { time: timeAt(position.at.toISOString(), country) }) : t('positionHint')}</Body>
                            </>
                        ) : (
                            <Body>{t('noPosition')}</Body>
                        )}
                    </YStack>

                    <YStack gap='$2'>
                        <Heading>{t('minors')}</Heading>
                        <Body>{t('minorsText')}</Body>
                    </YStack>

                    <YStack>
                        <LinkRow title={translate('Smayta.titles.alerts')} onPress={() => navigation.navigate('SmaytaAlerts')} testID='open-alerts' />
                        <LinkRow title={translate('Smayta.titles.permissions')} onPress={() => navigation.navigate('SmaytaPermissions')} testID='open-permissions' />
                    </YStack>
                </YStack>
            </ScrollView>
            <EmergencyBar />
        </YStack>
    );
};

export default SmaytaSafetyScreen;
