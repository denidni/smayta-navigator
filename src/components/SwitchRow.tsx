import React from 'react';
import { Pressable } from 'react-native';
import { Text, XStack, YStack } from 'tamagui';

/** Una opción que se enciende o se apaga: se toca la fila entera. */
const SwitchRow = ({ label, hint, value, onChange, testID }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void; testID?: string }) => (
    <Pressable
        onPress={() => onChange(!value)}
        accessibilityRole='switch'
        accessibilityState={{ checked: value }}
        aria-checked={value}
        accessibilityLabel={label}
        accessibilityHint={hint}
        testID={testID}
    >
        <XStack minHeight={64} py='$2' alignItems='center' gap='$3' borderBottomWidth={1} borderColor='$borderColor'>
            <YStack flex={1}>
                <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                    {label}
                </Text>
                {!!hint && (
                    <Text color='$textSecondary' fontSize='$4'>
                        {hint}
                    </Text>
                )}
            </YStack>
            {/* El interruptor solo se ve: lo que se toca y se lee es la fila. */}
            <XStack
                width={52}
                height={32}
                p={3}
                borderRadius={16}
                borderWidth={2}
                alignItems='center'
                justifyContent={value ? 'flex-end' : 'flex-start'}
                bg={value ? '$primary' : '$background'}
                borderColor={value ? '$primary' : '$textSecondary'}
            >
                <YStack width={22} height={22} borderRadius={11} bg={value ? '$white' : '$textSecondary'} />
            </XStack>
        </XStack>
    </Pressable>
);

export default SwitchRow;
