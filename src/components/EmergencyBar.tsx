import React from 'react';
import { Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, XStack, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { appCountry, dial, EMERGENCY_NUMBERS } from '../utils/smayta-safety';

/**
 * Los teléfonos de emergencia del país. Abren el teléfono con el número puesto;
 * funcionan sin internet y sin cuenta.
 */
export const EmergencyButtons = () => (
    <XStack gap='$2'>
        {EMERGENCY_NUMBERS[appCountry()].map(({ key, number }) => {
            const name = translate(`Smayta.safety.numbers.${key}`);
            return (
                <Pressable
                    key={key}
                    style={{ flex: 1 }}
                    onPress={() => dial(number)}
                    accessibilityRole='button'
                    accessibilityLabel={translate('Smayta.safety.callNumber', { name, number })}
                    testID={`emergency-${key}`}
                >
                    <YStack flex={1} minHeight={72} px='$1' py='$2' alignItems='center' justifyContent='center' borderRadius='$4' bg='$red-700'>
                        <Text color='$white' fontSize='$4' fontWeight='bold' textAlign='center'>
                            {name}
                        </Text>
                        <Text color='$white' fontSize='$7' fontWeight='bold'>
                            {number}
                        </Text>
                    </YStack>
                </Pressable>
            );
        })}
    </XStack>
);

/** Los mismos teléfonos, fijos abajo: al alcance del pulgar. */
const EmergencyBar = () => {
    const insets = useSafeAreaInsets();
    return (
        <YStack px='$3' pt='$3' pb={Math.max(insets.bottom, 16)} gap='$2' bg='$background' borderTopWidth={1} borderColor='$borderColor' testID='emergency-bar'>
            <Text color='$textPrimary' fontSize='$4'>
                {translate('Smayta.safety.emergencyHint')}
            </Text>
            <EmergencyButtons />
        </YStack>
    );
};

export default EmergencyBar;
