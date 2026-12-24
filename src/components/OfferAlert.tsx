import React from 'react';
import { Modal, I18nManager, Pressable, ScrollView } from 'react-native';
import { Button, Spinner, Text, XStack, YStack, useTheme } from 'tamagui';
import Svg, { Circle } from 'react-native-svg';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faBoxOpen, faHouseFlag, faMoneyBillWave, faRoute, faVolumeHigh, faVolumeXmark } from '@fortawesome/free-solid-svg-icons';
import { translate } from '../utils/localize';
import { formatMeters } from '../utils/format';
import { formatMoney, type CashToCollect } from '../utils/smayta-order';
import { HURRY_SECONDS, formatCountdown, type IncomingOffer } from '../utils/smayta-offer';

const RING = 132;
const STROKE = 10;
const RADIUS = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const attr = (place: any, key: string) => (typeof place?.getAttribute === 'function' ? place.getAttribute(key) : place?.[key]);
const addressOf = (place: any) => attr(place, 'address') || [attr(place, 'street1'), attr(place, 'city')].filter(Boolean).join(', ');

export type OfferDetails = {
    pickup: any | null;
    dropoff: any | null;
    /** Metros del conductor a la recogida. */
    toPickup: number | null;
    /** Metros del viaje (recogida → entrega). */
    tripDistance: number | null;
    cash: CashToCollect | null;
};

type Props = {
    offer: IncomingOffer;
    details: OfferDetails | null;
    seconds: number;
    fraction: number;
    accepting: boolean;
    declining: boolean;
    /** Sin sonido, vibración ni voz. El tiempo sigue corriendo y a la vista. */
    muted: boolean;
    onToggleMute: () => void;
    onAccept: () => void;
    onDecline: () => void;
};

/** Lo que se lee en voz alta: adónde va, cuánto hay hasta la recogida y el tiempo que queda. */
export function offerSpeech(offer: IncomingOffer, details: OfferDetails, seconds: number, hideAmounts: boolean): string {
    const stop = (label: string, place: any) => (place && addressOf(place) ? `${translate(label)}: ${addressOf(place)}` : null);
    return [
        translate(offer.kind === 'exclusive' ? 'Smayta.offer.titleExclusive' : 'Smayta.offer.titleOpen'),
        details.toPickup !== null ? translate('Smayta.offer.toPickup', { distance: formatMeters(details.toPickup) }) : null,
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
            <Text color={hurry ? color : theme.textPrimary?.val} fontSize={34} fontWeight='bold' style={{ fontVariant: ['tabular-nums'] }}>
                {formatCountdown(seconds)}
            </Text>
        </YStack>
    );
};

const Stop = ({ icon, label, place }: { icon: any; label: string; place: any }) => {
    const theme = useTheme();
    return (
        <XStack alignItems='flex-start' space='$3'>
            <YStack pt={2}>
                <FontAwesomeIcon icon={icon} color={theme.textSecondary.val} size={18} />
            </YStack>
            <YStack flex={1}>
                <Text color={theme.textSecondary?.val} fontSize={14}>
                    {label}
                </Text>
                <Text color={theme.textPrimary?.val} fontSize={17} fontWeight='bold' numberOfLines={2}>
                    {addressOf(place) || '—'}
                </Text>
            </YStack>
        </XStack>
    );
};

/**
 * SmaytaGo: oferta de viaje a pantalla completa, con cuenta atrás, como en las
 * apps de reparto grandes. Suena y vibra mientras está abierta (lo hace quien la
 * enseña, `OfferAlertHost`).
 */
const OfferAlert = ({ offer, details, seconds, fraction, accepting, declining, muted, onToggleMute, onAccept, onDecline }: Props) => {
    const theme = useTheme();
    const busy = accepting || declining;
    const exclusive = offer.kind === 'exclusive';

    return (
        <Modal visible animationType='slide' presentationStyle='fullScreen' onRequestClose={onDecline} statusBarTranslucent>
            <YStack flex={1} bg={theme.background?.val} px='$4' pt='$8' pb='$6' testID='offer-alert'>
                {/* En un teléfono pequeño se desplaza el viaje; los botones siempre se ven. */}
                <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
                    <YStack alignItems='center' space='$3' mb='$5'>
                        <Text color={theme.textPrimary?.val} fontSize={22} fontWeight='bold' textAlign='center'>
                            {translate(exclusive ? 'Smayta.offer.titleExclusive' : 'Smayta.offer.titleOpen')}
                        </Text>
                        <Text color={theme.textSecondary?.val} fontSize={14} textAlign='center'>
                            {translate(exclusive ? 'Smayta.offer.hintExclusive' : 'Smayta.offer.hintOpen')}
                        </Text>
                        <CountdownRing seconds={seconds} fraction={fraction} />
                    </YStack>

                    <YStack borderWidth={1} borderColor={theme.borderColor?.val} borderRadius='$4' bg={theme.surface?.val} p='$4' space='$4'>
                        {!details ? (
                            <XStack alignItems='center' justifyContent='center' space='$2' py='$4'>
                                <Spinner color={theme.textSecondary?.val} />
                                <Text color={theme.textSecondary?.val} fontSize={14}>
                                    {translate('Smayta.offer.loading')}
                                </Text>
                            </XStack>
                        ) : (
                            <>
                                <XStack space='$4' flexWrap='wrap'>
                                    {details.toPickup !== null && (
                                        <Text color={theme.textPrimary?.val} fontSize={17} fontWeight='bold' testID='offer-to-pickup'>
                                            {translate('Smayta.offer.toPickup', { distance: formatMeters(details.toPickup) })}
                                        </Text>
                                    )}
                                    {details.tripDistance ? (
                                        <XStack alignItems='center' space='$2'>
                                            <FontAwesomeIcon icon={faRoute} color={theme.textSecondary.val} size={14} />
                                            <Text color={theme.textSecondary?.val} fontSize={14}>
                                                {translate('Smayta.offer.trip', { distance: formatMeters(details.tripDistance) })}
                                            </Text>
                                        </XStack>
                                    ) : null}
                                </XStack>
                                {details.pickup && <Stop icon={faBoxOpen} label={translate('Smayta.offer.pickup')} place={details.pickup} />}
                                {details.dropoff && <Stop icon={faHouseFlag} label={translate('Smayta.offer.dropoff')} place={details.dropoff} />}
                                {details.cash && (
                                    <XStack alignItems='center' space='$3' bg={theme.warning?.val} borderWidth={1} borderColor={theme.warningBorder?.val} borderRadius='$4' p='$3'>
                                        <FontAwesomeIcon icon={faMoneyBillWave} color={theme.warningText.val} size={20} />
                                        <Text color={theme.warningText?.val} fontSize={14} fontWeight='bold' flex={1}>
                                            {translate('Smayta.offer.cash', { amount: formatMoney(details.cash.amount, details.cash.currency) })}
                                        </Text>
                                    </XStack>
                                )}
                            </>
                        )}
                    </YStack>
                </ScrollView>
                <YStack space='$3' pt='$3'>
                    <Pressable
                        onPress={onToggleMute}
                        accessibilityRole='button'
                        accessibilityLabel={translate(muted ? 'Smayta.offer.unmute' : 'Smayta.offer.mute')}
                        accessibilityHint={translate('Smayta.offer.muteHint')}
                        testID='offer-mute'
                    >
                        <XStack minHeight={48} alignItems='center' justifyContent='center' gap='$2'>
                            <FontAwesomeIcon icon={muted ? faVolumeXmark : faVolumeHigh} color={theme.textPrimary.val} size={18} />
                            <Text color={theme.textPrimary?.val} fontSize={17} fontWeight='bold'>
                                {translate(muted ? 'Smayta.offer.unmute' : 'Smayta.offer.mute')}
                            </Text>
                        </XStack>
                    </Pressable>
                    <Button height={64} bg={theme.success?.val} borderWidth={1} borderColor={theme.successBorder?.val} onPress={onAccept} disabled={busy} testID='offer-accept'>
                        {accepting && (
                            <Button.Icon>
                                <Spinner color={theme.successText.val} />
                            </Button.Icon>
                        )}
                        <Button.Text color={theme.successText?.val} fontSize={22} fontWeight='bold'>
                            {translate('Smayta.offer.accept')}
                        </Button.Text>
                    </Button>
                    <Button height={48} bg='transparent' borderWidth={1} borderColor={theme.borderColor?.val} onPress={onDecline} disabled={busy} testID='offer-decline'>
                        {declining && (
                            <Button.Icon>
                                <Spinner color={theme.textSecondary.val} />
                            </Button.Icon>
                        )}
                        <Button.Text color={theme.textSecondary?.val} fontSize={17}>
                            {translate('Smayta.offer.decline')}
                        </Button.Text>
                    </Button>
                    {exclusive && (
                        <Text color={theme.textSecondary?.val} fontSize={14} textAlign='center'>
                            {translate('Smayta.offer.declineCounts')}
                        </Text>
                    )}
                </YStack>
            </YStack>
        </Modal>
    );
};

export default OfferAlert;
