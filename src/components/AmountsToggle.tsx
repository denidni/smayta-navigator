import React from 'react';
import { Pressable } from 'react-native';
import { Text, XStack, useTheme } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faEye, faEyeSlash } from '@fortawesome/free-solid-svg-icons';
import { translate } from '../utils/localize';
import { toggleAmounts, useHiddenAmounts } from '../utils/smayta-privacy';

/** Botón para ocultar o enseñar los importes (utils/smayta-privacy.ts). */
const AmountsToggle = () => {
    const theme = useTheme();
    const hidden = useHiddenAmounts();
    return (
        <Pressable onPress={toggleAmounts} accessibilityRole='button' testID='amounts-toggle' style={{ minHeight: 48, justifyContent: 'center' }}>
            <XStack alignItems='center' space='$2' px='$2'>
                <FontAwesomeIcon icon={hidden ? faEye : faEyeSlash} size={18} color={theme.textPrimary?.val} />
                <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
                    {translate(hidden ? 'Smayta.income.show' : 'Smayta.income.hide')}
                </Text>
            </XStack>
        </Pressable>
    );
};

export default AmountsToggle;
