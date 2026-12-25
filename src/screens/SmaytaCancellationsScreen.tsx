import React, { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Text, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { getSmaytaToken, smayta, type CancelCase, type MyCancellations } from '../utils/smayta-api';
import { useBusyScreen } from '../utils/smayta-busy';
import { BigButton, Field, smaytaErrorMessage } from '../components/SmaytaUi';
import CancelQuestions, { when } from '../components/CancelQuestions';

/** Reclamar una decisión: la mira una persona de Smayta. */
const Claim = ({ item, onDone }: { item: CancelCase; onDone: (updated: CancelCase) => void }) => {
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const send = async () => {
        setBusy(true);
        try {
            onDone(await smayta.reclamarCancelacion(item.id, text.trim()));
            toast.success(translate('Smayta.cancel.claimSent'));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };
    return (
        <YStack space='$2'>
            <Field label={translate('Smayta.cancel.claimLabel')} value={text} onChangeText={setText} maxLength={1000} />
            <BigButton tone='info' title={translate('Smayta.cancel.claim')} onPress={send} loading={busy} disabled={text.trim().length < 5} />
        </YStack>
    );
};

const statusKey = (c: CancelCase) => (c.status !== 'decided' ? (c.claimed ? 'claimed' : 'open') : c.counts ? 'counts' : 'notCounts');

/** SmaytaGo: sus viajes cancelados, lo que falta por contar, si cuentan y su tasa. */
const SmaytaCancellationsScreen = () => {
    const navigation = useNavigation<any>();
    const [data, setData] = useState<MyCancellations | null>(null);
    const [loading, setLoading] = useState(false);
    // El servidor no lo tiene o ha fallado: no es lo mismo que no tener cancelaciones.
    const [unavailable, setUnavailable] = useState(false);
    // Contesta o reclama aquí: un viaje nuevo sale como aviso pequeño.
    useBusyScreen('cancellations');

    const load = useCallback(async () => {
        if (!getSmaytaToken()) return navigation.navigate('SmaytaAccount');
        setLoading(true);
        try {
            const mine = await smayta.misCancelaciones();
            setData(mine);
            setUnavailable(!mine);
        } catch (err) {
            setUnavailable(true);
            toast.error(smaytaErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [navigation]);
    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    const replace = (updated: CancelCase) => setData((d) => d && { ...d, cancelaciones: d.cancelaciones.map((c) => (c.id === updated.id ? updated : c)) });
    const rate = data?.stats.rate;

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
            <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={{ padding: 16, gap: 16 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
                {unavailable && !data && (
                    <YStack space='$3'>
                        <Text color='$textPrimary'>{translate('Smayta.cancel.unavailable')}</Text>
                        <BigButton tone='info' title={translate('common.retry')} onPress={load} loading={loading} />
                    </YStack>
                )}
                {data && (
                    <YStack space='$1'>
                        {rate !== null && rate !== undefined && (
                            <Text color='$textPrimary' fontSize='$8' fontWeight='bold' testID='cancel-rate'>
                                {translate('Smayta.cancel.rate', { percent: Math.round(rate * 1000) / 10 })}
                            </Text>
                        )}
                        <Text color='$textSecondary'>{translate('Smayta.cancel.rateHint', { caused: data.stats.caused, delivered: data.stats.delivered })}</Text>
                    </YStack>
                )}
                {data && !data.cancelaciones.length && <Text color='$textPrimary'>{translate('Smayta.cancel.empty')}</Text>}
                {data?.cancelaciones.map((c) => (
                    <YStack key={c.id} space='$2' pt='$4' borderTopWidth={1} borderColor='$borderColor'>
                        <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                            {translate(c.cancelled_by === 'driver' ? 'Smayta.cancel.byDriver' : 'Smayta.cancel.byCustomer')}
                        </Text>
                        <Text color='$textSecondary'>{when(c.cancelled_at)}</Text>
                        {!!c.reason && <Text color='$textPrimary'>{translate(`Smayta.cancel.reasons.${c.reason}`)}</Text>}
                        <Text color='$textPrimary'>{translate(`Smayta.cancel.status.${statusKey(c)}`)}</Text>
                        {!!c.decision_note && <Text color='$textPrimary'>{c.decision_note}</Text>}
                        {!!c.answer_until && <CancelQuestions item={c} onDone={replace} />}
                        {c.claimable && <Claim item={c} onDone={replace} />}
                    </YStack>
                ))}
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

export default SmaytaCancellationsScreen;
