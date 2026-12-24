import React from 'react';
import { Text } from 'tamagui';
import { translate } from '../utils/localize';
import { MASK, useHiddenAmounts } from '../utils/smayta-privacy';

/** Un importe ya escrito con su moneda; con los importes ocultos, puntos (y el lector de pantalla tampoco lo lee). */
const Amount = ({ value, ...props }: { value: string } & React.ComponentProps<typeof Text>) => {
    const hidden = useHiddenAmounts();
    return (
        <Text color='$textPrimary' style={{ fontVariant: ['tabular-nums'] }} accessibilityLabel={hidden ? translate('Smayta.income.hidden') : value} {...props}>
            {hidden ? MASK : value}
        </Text>
    );
};

export default Amount;
