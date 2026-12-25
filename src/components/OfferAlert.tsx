import React, { useState } from 'react';
import { Modal, I18nManager, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import { Button, Spinner, Text, XStack, YStack, getTokenValue, useTheme } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faBoxOpen, faHouseFlag, faMoneyBillWave, faVolumeHigh, faVolumeXmark } from '@fortawesome/free-solid-svg-icons';
import { translate } from '../utils/localize';
import { formatMoney, type CashToCollect } from '../utils/smayta-order';
import { HURRY_SECONDS, formatCountdown, type IncomingOffer, type TripPayment } from '../utils/smayta-offer';
import { formatDistance, formatNumber, formatTripTime, pointOf, type MapPoint, type OfferRoute, type RouteLeg } from '../utils/offer-route';
import type { OfferEarnings } from '../utils/smayta-api';
import { MASK } from '../utils/smayta-privacy';
import AmountsToggle from './AmountsToggle';
import OfferMap from './OfferMap';

const RING = 76;
const STROKE = 7;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Con la letra del móvil muy grande, lo que va en un hueco fijo (cuenta atrás,
 * botones, cabecera) crece solo hasta aquí. Los datos del viaje crecen enteros:
 * van en una lista que se desplaza.
 */
const MAX_FONT = 1.3;

const attr = (place: any, key: string) => (typeof place?.getAttribute === 'function' ? place.getAttribute(key) : place?.[key]);
const addressOf = (place: any) => attr(place, 'address') || [attr(place, 'street1'), attr(place, 'city')].filter(Boolean).join(', ');

export type OfferDetails = {
    pickup: any | null;
    dropoff: any | null;
    /** Metros del conductor a la recogida, en línea recta (mientras no hay ruta). */
    toPickup: number | null;
    /** Metros del viaje según Fleetbase (mientras no hay ruta). */
    tripDistance: number | null;
    cash: CashToCollect | null;
    payment: TripPayment;
};

/** La forma de pago cuando no hay un importe en efectivo que cobrar. */
const PAYMENT_TEXT: Record<TripPayment, string> = {
    cash: 'Smayta.offer.cashNoAmount',
    paid: 'Smayta.offer.paidOnline',
    store: 'Smayta.offer.paidStore',
    unknown: 'Smayta.offer.paymentUnknown',
};

type Props = {
    offer: IncomingOffer;
    details: OfferDetails | null;
    /** Las cuentas del viaje; null: aún no se sabe o no se puede saber (no se enseña). */
    earnings: OfferEarnings | null;
    route: OfferRoute | null;
    routeLoading: boolean;
    /** Dónde estaba el conductor al llegar la oferta. */
    driver: MapPoint | null;
    seconds: number;
    fraction: number;
    accepting: boolean;
    declining: boolean;
    /** Sin sonido, vibración ni voz. El tiempo sigue corriendo y a la vista. */
    muted: boolean;
    /** El conductor ha ocultado los importes: su ganancia se tapa, y la enseña desde aquí si quiere. */
    hideAmounts: boolean;
    onToggleMute: () => void;
    onAccept: () => void;
    onDecline: () => void;
};

/** Lo que se lee en voz alta: adónde va, cuánto hay hasta la recogida y el tiempo que queda. */
export function offerSpeech(offer: IncomingOffer, details: OfferDetails, seconds: number, hideAmounts: boolean): string {
    const stop = (label: string, place: any) => (place && addressOf(place) ? `${translate(label)}: ${addressOf(place)}` : null);
    return [
        translate(offer.kind === 'exclusive' ? 'Smayta.offer.titleExclusive' : 'Smayta.offer.titleOpen'),
        details.toPickup !== null ? translate('Smayta.offer.toPickup', { distance: formatDistance(details.toPickup) }) : null,
        stop('Smayta.offer.pickup', details.pickup),
        stop('Smayta.offer.dropoff', details.dropoff),
        details.cash && !hideAmounts ? translate('Smayta.offer.cash', { amount: formatMoney(details.cash.amount, details.cash.currency) }) : null,
        translate('Smayta.offer.secondsLeft', { seconds }),
    ]
        .filter(Boolean)
        .join('. ');
}

/** El anillo de la cuenta atrás: se vacía en el sentido de las agujas (al revés en árabe). */
export const CountdownRing = ({ seconds, fraction }: { seconds: number; fraction: number }) => {
    const theme = useTheme();
    const hurry = seconds <= HURRY_SECONDS;
    const color = hurry ? (theme['$red-500']?.val ?? '#ef4444') : (theme['$smayta-500']?.val ?? '#C0571A');
    return (
        <YStack
            width={RING}
            height={RING}
            alignItems='center'
            justifyContent='center'
            testID='offer-countdown'
            accessibilityRole='timer'
            accessibilityLabel={translate('Smayta.offer.secondsLeft', { seconds })}
        >
            <Svg width={RING} height={RING} style={{ position: 'absolute', transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }, { rotate: '-90deg' }] }}>
                <Circle cx={RING / 2} cy={RING / 2} r={RADIUS} stroke={theme.borderColor?.val ?? '#e5e7eb'} strokeWidth={STROKE} fill='none' />
                <Circle
                    cx={RING / 2}
                    cy={RING / 2}
                    r={RADIUS}
                    stroke={color}
                    strokeWidth={STROKE}
                    fill='none'
                    strokeLinecap='round'
                    strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
                    strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
                />
            </Svg>
            <Text color={hurry ? color : theme.textPrimary?.val} fontSize={20} fontWeight='bold' maxFontSizeMultiplier={1.15} style={{ fontVariant: ['tabular-nums'] }}>
                {formatCountdown(seconds)}
            </Text>
        </YStack>
    );
};

/** Una parada con lo que se tarda en llegar a ella: por la ruta si se sabe y, si no, solo la distancia aproximada. */
const Stop = ({ icon, title, place, leg, fallback, testID }: { icon: any; title: string; place: any; leg: RouteLeg | null; fallback: string | null; testID: string }) => {
    const theme = useTheme();
    const reach = leg ? `${formatTripTime(leg.duration_s)} · ${formatDistance(leg.distance_m)}` : fallback;
    return (
        <XStack alignItems='flex-start' space='$3'>
            <YStack pt={3} width={20}>
                <FontAwesomeIcon icon={icon} color={theme.textSecondary?.val} size={18} />
            </YStack>
            <YStack flex={1}>
                <XStack alignItems='baseline' flexWrap='wrap' columnGap='$2'>
                    {reach && (
                        <Text color={theme.textPrimary?.val} fontSize={17} fontWeight='bold' testID={testID}>
                            {reach}
                        </Text>
                    )}
                    <Text color={theme.textSecondary?.val} fontSize={14}>
                        {title}
                    </Text>
                </XStack>
                <Text color={theme.textPrimary?.val} fontSize={16} numberOfLines={2}>
                    {addressOf(place) || '—'}
                </Text>
            </YStack>
        </XStack>
    );
};

/** Una línea de las cuentas del viaje. El lector de pantalla la lee entera. */
const Line = ({ label, amount, hidden, testID }: { label: string; amount: string; hidden: boolean; testID: string }) => {
    const theme = useTheme();
    return (
        <XStack
            justifyContent='space-between'
            alignItems='baseline'
            space='$3'
            accessible
            accessibilityLabel={`${label}: ${hidden ? translate('Smayta.income.hidden') : amount}`}
            testID={testID}
        >
            <Text color={theme.textSecondary?.val} fontSize={15} flexShrink={1}>
                {label}
            </Text>
            <Text color={theme.textPrimary?.val} fontSize={16} style={{ fontVariant: ['tabular-nums'] }}>
                {hidden ? MASK : amount}
            </Text>
        </XStack>
    );
};

/** Las cuentas del viaje: tarifa, impuestos, comisión y lo que queda, que es una estimación y se dice. */
const Earnings = ({ earnings, hidden, compact }: { earnings: OfferEarnings; hidden: boolean; compact?: boolean }) => {
    const theme = useTheme();
    const money = (amount: number) => formatMoney(amount, earnings.currency_code.toUpperCase());
    const minus = (amount: number) => `\u2212${money(amount)}`;
    const estimate = hidden ? MASK : money(earnings.net);
    const estimateLabel = `${translate('Smayta.offer.earn')}: ${hidden ? translate('Smayta.income.hidden') : estimate}`;
    if (compact) {
        return (
            <YStack testID='offer-earnings' accessible accessibilityLabel={estimateLabel}>
                <Text color={theme.textSecondary?.val} fontSize={14}>
                    {translate('Smayta.offer.earn')}
                </Text>
                <Text color={theme.textPrimary?.val} fontSize={24} fontWeight='bold' numberOfLines={1} adjustsFontSizeToFit>
                    {estimate}
                </Text>
            </YStack>
        );
    }
    return (
        <YStack testID='offer-earnings' space='$1'>
            <Line label={translate(earnings.taxes > 0 ? 'Smayta.offer.fare' : 'Smayta.offer.fareNoTax')} amount={money(earnings.fare)} hidden={hidden} testID='offer-fare' />
            {earnings.taxes > 0 && <Line label={translate('Smayta.offer.taxes')} amount={minus(earnings.taxes)} hidden={hidden} testID='offer-taxes' />}
            <Line
                label={translate('Smayta.offer.commission', { rate: formatNumber(earnings.commission_rate, 2) })}
                amount={minus(earnings.commission)}
                hidden={hidden}
                testID='offer-commission'
            />
            <XStack
                justifyContent='space-between'
                alignItems='baseline'
                flexWrap='wrap'
                columnGap='$3'
                pt='$2'
                mt='$1'
                borderTopWidth={1}
                borderColor={theme.borderColor?.val}
                accessible
                accessibilityLabel={estimateLabel}
                testID='offer-estimate'
            >
                <Text color={theme.textPrimary?.val} fontSize={16} fontWeight='bold'>
                    {translate('Smayta.offer.earn')}
                </Text>
                <Text color={theme.textPrimary?.val} fontSize={26} fontWeight='bold' style={{ fontVariant: ['tabular-nums'] }}>
                    {estimate}
                </Text>
            </XStack>
            <Text color={theme.textSecondary?.val} fontSize={13}>
                {translate('Smayta.offer.estimateNote')}
            </Text>
            {hidden && <AmountsToggle />}
        </YStack>
    );
};

/**
 * SmaytaGo: oferta de viaje a pantalla completa, con la tarifa y la ganancia estimada,
 * la ruta en el mapa y la cuenta atrás. Suena y vibra mientras está abierta (lo
 * hace quien la enseña, `OfferAlertHost`). Con el mapa en grande siguen a la
 * vista la cuenta atrás y los botones.
 */
const OfferAlert = ({ offer, details, earnings, route, routeLoading, driver, seconds, fraction, accepting, declining, muted, hideAmounts, onToggleMute, onAccept, onDecline }: Props) => {
    const theme = useTheme();
    const [expanded, setExpanded] = useState(false);
    // En un móvil bajo cede el mapa (se puede ampliar), no los datos del viaje.
    const short = useWindowDimensions().height < 700;
    // Bajo la cámara y sobre la barra de inicio del iPhone.
    const insets = useSafeAreaInsets();
    const busy = accepting || declining;
    const exclusive = offer.kind === 'exclusive';
    const pickup = pointOf(details?.pickup);
    const dropoff = pointOf(details?.dropoff);
    const hasMap = !!(pickup || dropoff);
    const big = expanded && hasMap;
    const tripFallback = details?.tripDistance ? translate('Smayta.offer.trip', { distance: formatDistance(details.tripDistance) }) : null;
    const times = [route?.to_pickup, route?.trip].map((leg) => (leg ? `${formatTripTime(leg.duration_s)} · ${formatDistance(leg.distance_m)}` : null));
    // Sin entrega conocida, lo que mide el viaje se dice igual.
    const tripReach = times[1] ?? tripFallback;

    // En un móvil bajo, solo el icono junto a la nota: el sitio es para las direcciones.
    const muteButton = (
        <Pressable
            onPress={onToggleMute}
            accessibilityRole='button'
            accessibilityLabel={translate(muted ? 'Smayta.offer.unmute' : 'Smayta.offer.mute')}
            accessibilityHint={translate('Smayta.offer.muteHint')}
            testID='offer-mute'
        >
            <XStack minHeight={48} minWidth={48} alignItems='center' justifyContent='center' gap='$2'>
                <FontAwesomeIcon icon={muted ? faVolumeXmark : faVolumeHigh} color={theme.textPrimary?.val} size={short ? 22 : 18} />
                {!short && (
                    <Text color={theme.textPrimary?.val} fontSize={17} fontWeight='bold' maxFontSizeMultiplier={MAX_FONT}>
                        {translate(muted ? 'Smayta.offer.unmute' : 'Smayta.offer.mute')}
                    </Text>
                )}
            </XStack>
        </Pressable>
    );

    return (
        <Modal visible animationType='slide' presentationStyle='fullScreen' onRequestClose={big ? () => setExpanded(false) : onDecline} statusBarTranslucent>
            <YStack
                flex={1}
                bg={theme.background?.val}
                pt={Math.max(short ? getTokenValue('$6', 'space') : getTokenValue('$8', 'space'), insets.top + 10)}
                pb={Math.max(short ? getTokenValue('$3', 'space') : getTokenValue('$5', 'space'), insets.bottom)}
                testID='offer-alert'
            >
                <XStack alignItems='center' px='$4' pb='$3' space='$3'>
                    <YStack flex={1}>
                        {big && earnings ? (
                            <Earnings earnings={earnings} hidden={hideAmounts} compact />
                        ) : (
                            <>
                                <Text color={theme.textPrimary?.val} fontSize={22} fontWeight='bold' maxFontSizeMultiplier={MAX_FONT}>
                                    {translate(exclusive ? 'Smayta.offer.titleExclusive' : 'Smayta.offer.titleOpen')}
                                </Text>
                                {!big && (
                                    <Text color={theme.textSecondary?.val} fontSize={14} maxFontSizeMultiplier={MAX_FONT}>
                                        {translate(exclusive ? 'Smayta.offer.hintExclusive' : 'Smayta.offer.hintOpen')}
                                    </Text>
                                )}
                            </>
                        )}
                    </YStack>
                    <CountdownRing seconds={seconds} fraction={fraction} />
                </XStack>

                {hasMap && (
                    <YStack flex={1} minHeight={short ? 90 : 150}>
                        <OfferMap driver={driver} pickup={pickup} dropoff={dropoff} route={route} expanded={big} onToggle={() => setExpanded((v) => !v)} />
                    </YStack>
                )}

                {big ? (
                    (times[0] || times[1]) && (
                        <XStack px='$4' pt='$3' space='$4'>
                            {times.map(
                                (time, n) =>
                                    time && (
                                        <YStack key={n} flex={1}>
                                            <Text color={theme.textPrimary?.val} fontSize={16} fontWeight='bold'>
                                                {time}
                                            </Text>
                                            <Text color={theme.textSecondary?.val} fontSize={13}>
                                                {translate(n === 0 ? 'Smayta.offer.legPickup' : 'Smayta.offer.legTrip')}
                                            </Text>
                                        </YStack>
                                    )
                            )}
                        </XStack>
                    )
                ) : (
                    <ScrollView style={{ flexGrow: hasMap ? 0 : 1, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: short ? 8 : 14, gap: short ? 8 : 14 }}>
                        {earnings && <Earnings earnings={earnings} hidden={hideAmounts} />}
                        {!details ? (
                            <XStack alignItems='center' justifyContent='center' space='$2' py='$4'>
                                <Spinner color={theme.textSecondary?.val} />
                                <Text color={theme.textSecondary?.val} fontSize={14}>
                                    {translate('Smayta.offer.loading')}
                                </Text>
                            </XStack>
                        ) : (
                            <>
                                {details.pickup && (
                                    <Stop
                                        icon={faBoxOpen}
                                        title={translate('Smayta.offer.pickup')}
                                        place={details.pickup}
                                        leg={route?.to_pickup ?? null}
                                        fallback={details.toPickup !== null ? translate('Smayta.offer.toPickup', { distance: formatDistance(details.toPickup) }) : null}
                                        testID='offer-to-pickup'
                                    />
                                )}
                                {details.dropoff ? (
                                    <Stop
                                        icon={faHouseFlag}
                                        title={translate('Smayta.offer.dropoff')}
                                        place={details.dropoff}
                                        leg={route?.trip ?? null}
                                        fallback={tripFallback}
                                        testID='offer-trip'
                                    />
                                ) : (
                                    tripReach && (
                                        <Text color={theme.textPrimary?.val} fontSize={17} fontWeight='bold' testID='offer-trip'>
                                            {tripReach}
                                        </Text>
                                    )
                                )}
                                {routeLoading && (
                                    <Text color={theme.textSecondary?.val} fontSize={14}>
                                        {translate('Smayta.offer.routeLoading')}
                                    </Text>
                                )}
                                {details.cash ? (
                                    <XStack alignItems='center' space='$3' bg={theme.warning?.val} borderWidth={1} borderColor={theme.warningBorder?.val} borderRadius='$4' p='$3'>
                                        <FontAwesomeIcon icon={faMoneyBillWave} color={theme.warningText?.val} size={20} />
                                        <Text color={theme.warningText?.val} fontSize={14} fontWeight='bold' flex={1}>
                                            {translate('Smayta.offer.cash', { amount: formatMoney(details.cash.amount, details.cash.currency) })}
                                        </Text>
                                    </XStack>
                                ) : (
                                    <Text color={theme.textSecondary?.val} fontSize={14} testID='offer-payment'>
                                        {translate(PAYMENT_TEXT[details.payment])}
                                    </Text>
                                )}
                            </>
                        )}
                    </ScrollView>
                )}

                <YStack px='$4' pt='$3' space='$2'>
                    {!short && muteButton}
                    <XStack space='$3'>
                        <Button flex={1} height={60} px='$2' bg='transparent' borderWidth={1} borderColor={theme.borderColor?.val} onPress={onDecline} disabled={busy} testID='offer-decline'>
                            {declining && (
                                <Button.Icon>
                                    <Spinner color={theme.textSecondary?.val} />
                                </Button.Icon>
                            )}
                            <Button.Text color={theme.textSecondary?.val} fontSize={17} maxFontSizeMultiplier={1.1}>
                                {translate('Smayta.offer.decline')}
                            </Button.Text>
                        </Button>
                        <Button flex={2} height={60} bg={theme.success?.val} borderWidth={1} borderColor={theme.successBorder?.val} onPress={onAccept} disabled={busy} testID='offer-accept'>
                            {accepting && (
                                <Button.Icon>
                                    <Spinner color={theme.successText?.val} />
                                </Button.Icon>
                            )}
                            <Button.Text color={theme.successText?.val} fontSize={22} fontWeight='bold' maxFontSizeMultiplier={MAX_FONT}>
                                {translate('Smayta.offer.accept')}
                            </Button.Text>
                        </Button>
                    </XStack>
                    <XStack alignItems='center' justifyContent='center' space='$2'>
                        {short && muteButton}
                        {exclusive && !big && (
                            <Text color={theme.textSecondary?.val} fontSize={13} textAlign='center' flexShrink={1} maxFontSizeMultiplier={MAX_FONT}>
                                {translate('Smayta.offer.declineCounts')}
                            </Text>
                        )}
                    </XStack>
                </YStack>
            </YStack>
        </Modal>
    );
};

export default OfferAlert;
