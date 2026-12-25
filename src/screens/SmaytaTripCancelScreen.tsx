import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Button, Text, YStack } from 'tamagui';
import { useLocation } from '../contexts/LocationContext';
import { useOrderManager } from '../contexts/OrderManagerContext';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { CANCEL_REASONS, smayta, type CancelCase, type CancelReason } from '../utils/smayta-api';
import { freshLocation, recentPositions } from '../utils/smayta-trip';
import { useBusyScreen } from '../utils/smayta-busy';
import { BigButton, Field, smaytaErrorMessage } from '../components/SmaytaUi';
import CancelQuestions from '../components/CancelQuestions';

/**
 * SmaytaGo: cancelar un viaje aceptado. Se piden el motivo y, después, qué pasó;
 * Smayta lo compara con las posiciones y con lo que cuenta el cliente
 * (docs/transporte.md del repo de Smayta, «Cancelar un viaje aceptado»).
 */
const SmaytaTripCancelScreen = ({ route }) => {
    const orderId: string = route.params?.orderId;
    const navigation = useNavigation<any>();
    const { trackLocation } = useLocation();
    const { reloadCurrentOrders, reloadActiveOrders } = useOrderManager();
    const [reason, setReason] = useState<CancelReason | null>(null);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [item, setItem] = useState<CancelCase | null>(null);
    useBusyScreen('cancel');

    const leave = () => navigation.popToTop();

    const cancel = async () => {
        if (!reason) return;
        setBusy(true);
        try {
            // Apunta dónde está ahora solo si el seguimiento sigue activo; la última guardada puede ser de antes de apagarlo.
            await freshLocation(trackLocation, null);
            const created = await smayta.cancelarViaje(orderId, { reason, note: note.trim() || null, positions: recentPositions() });
            reloadCurrentOrders?.();
            reloadActiveOrders?.();
            toast.success(translate('Smayta.cancel.done'));
            if (created.answer_until) setItem(created);
            else leave();
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
            <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
                {item ? (
                    <YStack space='$4'>
                        <Text color='$textPrimary' fontSize='$7' fontWeight='bold'>
                            {translate('Smayta.cancel.questionsTitle')}
                        </Text>
                        <CancelQuestions item={item} onDone={leave} />
                        <Button bg='transparent' onPress={leave}>
                            <Button.Text color='$textSecondary'>{translate('Smayta.cancel.later')}</Button.Text>
                        </Button>
                    </YStack>
                ) : (
                    <YStack space='$4'>
                        <Text color='$textPrimary' fontSize='$7' fontWeight='bold'>
                            {translate('Smayta.cancel.why')}
                        </Text>
                        <YStack space='$2' accessibilityRole='radiogroup'>
                            {CANCEL_REASONS.map((value) => (
                                <Pressable
                                    key={value}
                                    onPress={() => setReason(value)}
                                    accessibilityRole='radio'
                                    accessibilityState={{ selected: reason === value }}
                                    testID={`cancel-reason-${value}`}
                                >
                                    <YStack
                                        minHeight={52}
                                        justifyContent='center'
                                        px='$3'
                                        py='$2'
                                        borderRadius='$4'
                                        borderWidth={2}
                                        borderColor={reason === value ? '$primary' : '$borderColor'}
                                        bg='$surface'
                                    >
                                        <Text color='$textPrimary' fontSize='$5'>
                                            {translate(`Smayta.cancel.reasons.${value}`)}
                                        </Text>
                                    </YStack>
                                </Pressable>
                            ))}
                        </YStack>
                        <Field label={translate('Smayta.cancel.note')} value={note} onChangeText={setNote} maxLength={1000} />
                        <Text color='$textPrimary'>{translate('Smayta.cancel.warning')}</Text>
                        <Text color='$textSecondary'>{translate('Smayta.cancel.positions')}</Text>
                        <BigButton tone='error' title={translate('Smayta.cancel.button')} onPress={cancel} loading={busy} disabled={!reason} />
                    </YStack>
                )}
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

export default SmaytaTripCancelScreen;
