import React, { useState } from 'react';
import { Pressable, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, TextArea, XStack, YStack } from 'tamagui';
import { useLocation } from '../contexts/LocationContext';
import useDriving from '../hooks/use-driving';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { smayta, type HelpKind } from '../utils/smayta-api';
import { positionOf } from '../utils/smayta-safety';
import { BigButton, smaytaErrorMessage } from '../components/SmaytaUi';
import { EmergencyButtons } from '../components/EmergencyBar';
import SwitchRow from '../components/SwitchRow';

const KINDS: HelpKind[] = ['accident', 'threat', 'vehicle', 'customer', 'package', 'minor', 'other'];
/** Aquí puede haber peligro: primero, emergencias. */
const URGENT: HelpKind[] = ['accident', 'threat'];
const t = (key: string, vars?: object) => translate(`Smayta.safety.${key}`, vars);

/** Pedir ayuda a Smayta, con el viaje si lo hay. La ubicación solo se manda si el conductor lo marca. */
const SmaytaHelpScreen = ({ route }: { route?: { params?: { order?: string | null; reference?: string | null } } }) => {
    const navigation = useNavigation<any>();
    const insets = useSafeAreaInsets();
    const { location } = useLocation();
    const driving = useDriving();
    const [kind, setKind] = useState<HelpKind | null>(null);
    const [detail, setDetail] = useState('');
    const [withPosition, setWithPosition] = useState(false);
    const [sending, setSending] = useState(false);
    const position = positionOf(location);

    const send = async () => {
        if (!kind || sending) return;
        setSending(true);
        try {
            await smayta.pedirAyuda({
                order: route?.params?.order ?? null,
                kind,
                detail: detail.trim() || null,
                location: withPosition && position ? { lat: position.lat, lng: position.lng } : null,
            });
            toast.success(t('helpSent'));
            if (navigation.isFocused()) return navigation.goBack();
            // Ya ha salido: volver cerraría otra pantalla. Queda vacía, para no enviar lo mismo dos veces.
            setKind(null);
            setDetail('');
            setWithPosition(false);
            setSending(false);
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
            setSending(false);
        }
    };

    return (
        <YStack flex={1} bg='$background'>
            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }} keyboardShouldPersistTaps='handled'>
                <YStack gap='$5'>
                    <Text color='$textPrimary' fontSize='$4'>
                        {route?.params?.reference ? t('helpTrip', { reference: route.params.reference }) : t('helpNoTrip')}
                    </Text>
                    <YStack accessibilityRole='radiogroup' accessibilityLabel={t('what')}>
                        <Text color='$textPrimary' fontSize='$6' fontWeight='bold' accessibilityRole='header'>
                            {t('what')}
                        </Text>
                        {KINDS.map((option) => {
                            const selected = kind === option;
                            return (
                                <Pressable
                                    key={option}
                                    onPress={() => setKind(option)}
                                    accessibilityRole='radio'
                                    accessibilityState={{ checked: selected }}
                                    aria-checked={selected}
                                    testID={`kind-${option}`}
                                >
                                    <XStack minHeight={56} alignItems='center' gap='$3' borderBottomWidth={1} borderColor='$borderColor'>
                                        <YStack
                                            width={24}
                                            height={24}
                                            borderRadius={12}
                                            borderWidth={2}
                                            borderColor={selected ? '$primary' : '$textSecondary'}
                                            alignItems='center'
                                            justifyContent='center'
                                        >
                                            {selected && <YStack width={12} height={12} borderRadius={6} bg='$primary' />}
                                        </YStack>
                                        <Text color='$textPrimary' fontSize='$5' fontWeight={selected ? 'bold' : 'normal'} flex={1}>
                                            {t(`kind.${option}`)}
                                        </Text>
                                    </XStack>
                                </Pressable>
                            );
                        })}
                    </YStack>
                    {!!kind && (URGENT.includes(kind) || kind === 'minor') && (
                        <Text color='$textPrimary' fontSize='$4' fontWeight='bold' accessibilityLiveRegion='polite' testID='help-advice'>
                            {t(kind === 'minor' ? 'minorAdvice' : 'urgentAdvice')}
                        </Text>
                    )}
                    {!!kind && URGENT.includes(kind) && <EmergencyButtons />}
                    {driving ? (
                        <Text color='$textPrimary' fontSize='$4'>
                            {t('driving')}
                        </Text>
                    ) : (
                        <YStack gap='$1'>
                            <Text color='$textSecondary' fontSize='$4' fontWeight='bold'>
                                {t('detail')}
                            </Text>
                            <TextArea
                                value={detail}
                                onChangeText={setDetail}
                                maxLength={1000}
                                minHeight={96}
                                fontSize='$5'
                                bg='$surface'
                                color='$textPrimary'
                                borderColor='$borderColor'
                                textAlignVertical='top'
                                accessibilityLabel={t('detail')}
                                testID='help-detail'
                            />
                        </YStack>
                    )}
                    {position && <SwitchRow label={t('sendPosition')} hint={t('sendPositionHint')} value={withPosition} onChange={setWithPosition} testID='send-position' />}
                </YStack>
            </ScrollView>
            <YStack px='$3' pt='$3' pb={Math.max(insets.bottom, 16)} borderTopWidth={1} borderColor='$borderColor'>
                <BigButton title={t('send')} onPress={send} loading={sending} disabled={!kind} />
            </YStack>
        </YStack>
    );
};

export default SmaytaHelpScreen;
