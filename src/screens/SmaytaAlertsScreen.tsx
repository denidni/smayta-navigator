import React, { useState } from 'react';
import { ScrollView } from 'react-native';
import { Text, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { setAlertPref, useAlertPref } from '../utils/smayta-local';
import { speak, stopSpeaking } from '../utils/smayta-voice';
import { BigButton } from '../components/SmaytaUi';
import SwitchRow from '../components/SwitchRow';

const t = (key: string) => translate(`Smayta.alerts.${key}`);

/** Cómo avisa la app de las ofertas y de los cambios del viaje. Apagarlos no quita la oferta ni su tiempo. */
const SmaytaAlertsScreen = () => {
    const sound = useAlertPref('sound');
    const vibration = useAlertPref('vibration');
    const voice = useAlertPref('voice');
    const [noVoice, setNoVoice] = useState(false);

    const test = async () => setNoVoice(!(await speak(t('sample'), { force: true })));
    const toggleVoice = (on: boolean) => {
        setAlertPref('voice', on);
        if (on) return test();
        stopSpeaking();
        setNoVoice(false);
    };

    return (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
            <YStack gap='$5'>
                <Text color='$textPrimary' fontSize='$4'>
                    {t('intro')}
                </Text>
                <YStack>
                    <SwitchRow label={t('sound')} hint={t('soundHint')} value={sound} onChange={(on) => setAlertPref('sound', on)} testID='pref-sound' />
                    <SwitchRow label={t('vibration')} value={vibration} onChange={(on) => setAlertPref('vibration', on)} testID='pref-vibration' />
                    <SwitchRow label={t('voice')} hint={t('voiceHint')} value={voice} onChange={toggleVoice} testID='pref-voice' />
                </YStack>
                {!sound && !vibration && !voice && (
                    <Text color='$textPrimary' fontSize='$4' fontWeight='bold' accessibilityLiveRegion='polite' testID='all-off'>
                        {t('allOff')}
                    </Text>
                )}
                {noVoice && (
                    <Text color='$textPrimary' fontSize='$4' fontWeight='bold' accessibilityLiveRegion='polite' testID='no-voice'>
                        {t('noVoice')}
                    </Text>
                )}
                {voice && <BigButton tone='info' title={t('test')} onPress={test} />}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaAlertsScreen;
