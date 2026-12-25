import React from 'react';
import { Platform } from 'react-native';
import { Portal } from '@gorhom/portal';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text, XStack, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { HURRY_SECONDS, formatCountdown, type IncomingOffer } from '../utils/smayta-offer';

type Props = { offer: IncomingOffer; seconds: number; onOpen: () => void };

/**
 * SmaytaGo: viaje nuevo mientras el conductor escribe o cierra otro. Arriba, sin
 * tapar lo que hace, con el tiempo que le queda; se abre entero si lo toca.
 */
const OfferBanner = ({ offer, seconds, onOpen }: Props) => {
    const insets = useSafeAreaInsets();
    const banner = (
        <YStack position='absolute' top={insets.top + 8} left={12} right={12} zIndex={1000} pointerEvents='box-none'>
            <XStack
                alignItems='center'
                space='$3'
                bg='$surface'
                borderWidth={2}
                borderColor='$primary'
                borderRadius='$4'
                px='$3'
                py='$2'
                onPress={onOpen}
                testID='offer-banner'
                accessibilityRole='button'
                accessibilityLiveRegion='polite'
            >
                <YStack flex={1}>
                    <Text color='$textPrimary' fontSize={17} fontWeight='bold'>
                        {translate(offer.kind === 'exclusive' ? 'Smayta.offer.titleExclusive' : 'Smayta.offer.titleOpen')}
                    </Text>
                    <Text color='$textSecondary' fontSize={14}>
                        {translate('Smayta.offer.bannerHint')}
                    </Text>
                </YStack>
                <Text color={seconds <= HURRY_SECONDS ? '$red-500' : '$textPrimary'} fontSize={20} fontWeight='bold' style={{ fontVariant: ['tabular-nums'] }}>
                    {formatCountdown(seconds)}
                </Text>
                <Button size='$4' bg='$primary' onPress={onOpen} testID='offer-banner-open'>
                    <Button.Text color='$white' fontWeight='bold'>
                        {translate('Smayta.offer.bannerOpen')}
                    </Button.Text>
                </Button>
            </XStack>
        </YStack>
    );
    // En iOS las pantallas «modal» son nativas y quedan por encima de la app: hace falta su propia ventana.
    return <Portal hostName='OfferBannerPortal'>{Platform.OS === 'ios' ? <FullWindowOverlay>{banner}</FullWindowOverlay> : banner}</Portal>;
};

export default OfferBanner;
