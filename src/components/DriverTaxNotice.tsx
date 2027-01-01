import React from 'react';
import { Text } from 'tamagui';
import { translate } from '../utils/localize';
import { Card } from './SmaytaUi';

/** Argelia: lo que Smayta declara a la DGI de cada conductor (docs/plataforma-dz.md en el repo de Smayta). */
export const DriverTaxNotice = () => (
    <Card tone='info'>
        <Text color='$infoText' fontWeight='bold'>
            {translate('Smayta.driver.taxNoticeTitle')}
        </Text>
        <Text color='$infoText' fontSize='$3'>
            {translate('Smayta.driver.taxNotice')}
        </Text>
    </Card>
);
