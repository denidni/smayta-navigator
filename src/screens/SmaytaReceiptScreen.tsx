import React from 'react';
import { ScrollView, Share } from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import type { IncomeTrip } from '../utils/smayta-api';
import { receiptLines, receiptText } from '../utils/smayta-income';
import { BigButton } from '../components/SmaytaUi';
import Amount from '../components/Amount';
import AmountsToggle from '../components/AmountsToggle';

/** Recibo de un viaje del conductor: un resumen para él, no una factura. */
const SmaytaReceiptScreen = ({ route }) => {
    const { trip, country, currency } = route.params as { trip: IncomeTrip; country: string; currency: string };
    const e = trip.earnings;

    return (
        <ScrollView contentContainerStyle={{ padding: 16 }}>
            <YStack space='$4' testID='receipt'>
                {e && (
                    <XStack justifyContent='flex-end'>
                        <AmountsToggle />
                    </XStack>
                )}
                <YStack>
                    {receiptLines(trip, country, currency).map((line) => (
                        <XStack key={line.key} justifyContent='space-between' alignItems='center' gap='$3' py='$2' borderBottomWidth={1} borderColor='$borderColor' accessible>
                            <Text color='$textSecondary' fontSize='$4' flex={1}>
                                {line.label}
                            </Text>
                            {line.money ? (
                                <Amount value={line.value} fontSize={line.strong ? '$7' : '$4'} fontWeight={line.strong ? 'bold' : 'normal'} />
                            ) : (
                                <Text color='$textPrimary' fontSize='$4' flexShrink={1} textAlign='right'>
                                    {line.value}
                                </Text>
                            )}
                        </XStack>
                    ))}
                </YStack>
                {!e && (
                    <Text color='$textPrimary' fontSize='$4'>
                        {translate(trip.company ? 'Smayta.income.company' : 'Smayta.income.status.pending')}
                    </Text>
                )}
                {e?.adjusted && (
                    <Text color='$textPrimary' fontSize='$4'>
                        {translate('Smayta.income.receipt.adjusted')}
                    </Text>
                )}
                {e && (
                    <Text color='$textSecondary' fontSize='$4'>
                        {translate(trip.status === 'paid' ? 'Smayta.income.finalHint' : 'Smayta.income.estimatedHint')}
                    </Text>
                )}
                <Text color='$textSecondary' fontSize='$4'>
                    {translate('Smayta.income.receipt.notInvoice')}
                </Text>
                {e && (
                    <BigButton
                        tone='info'
                        title={translate('Smayta.income.receipt.share')}
                        onPress={() => Share.share({ message: receiptText(trip, country, currency) }).catch(() => undefined)}
                    />
                )}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaReceiptScreen;
