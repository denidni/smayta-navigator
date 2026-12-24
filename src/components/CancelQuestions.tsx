import React, { useState } from 'react';
import { Text, YStack } from 'tamagui';
import { getLocale, translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { smayta, type CancelAnswers, type CancelCase } from '../utils/smayta-api';
import { BigButton, Chips, Field, smaytaErrorMessage } from './SmaytaUi';

const INTL_LOCALE = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };
export const when = (iso: string) => new Intl.DateTimeFormat(INTL_LOCALE[getLocale()] ?? 'es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

const Question = ({ text, children }: { text: string; children: React.ReactNode }) => (
    <YStack space='$2'>
        <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
            {text}
        </Text>
        {children}
    </YStack>
);

/**
 * SmaytaGo: qué pasó en un viaje cancelado, según el conductor. Al cliente se le
 * pregunta lo mismo por su lado; ninguno ve lo que contesta el otro.
 */
const CancelQuestions = ({ item, onDone }: { item: CancelCase; onDone: (updated: CancelCase) => void }) => {
    const [together, setTogether] = useState<'yes' | 'no' | null>(null);
    const [askedBy, setAskedBy] = useState<CancelAnswers['asked_by'] | null>(null);
    const [tripMade, setTripMade] = useState<'yes' | 'no' | null>(null);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const yesNo = [
        { value: 'yes' as const, label: translate('Smayta.cancel.yes') },
        { value: 'no' as const, label: translate('Smayta.cancel.no') },
    ];

    const send = async () => {
        if (!together || !askedBy || !tripMade) return;
        setBusy(true);
        try {
            const updated = await smayta.contestarCancelacion(item.id, { together: together === 'yes', asked_by: askedBy, trip_made: tripMade === 'yes', note: note.trim() || null });
            toast.success(translate('Smayta.cancel.answersSent'));
            onDone(updated);
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <YStack space='$4' testID='cancel-questions'>
            <Text color='$textSecondary' fontSize='$4'>
                {translate('Smayta.cancel.questionsHint', { date: when(item.answer_until!) })}
            </Text>
            <Question text={translate('Smayta.cancel.together')}>
                <Chips options={yesNo} value={together} onChange={setTogether} />
            </Question>
            <Question text={translate('Smayta.cancel.askedBy')}>
                <Chips
                    options={(['driver', 'customer', 'nobody'] as const).map((value) => ({ value, label: translate(`Smayta.cancel.asked.${value}`) }))}
                    value={askedBy}
                    onChange={setAskedBy}
                />
            </Question>
            <Question text={translate('Smayta.cancel.tripMade')}>
                <Chips options={yesNo} value={tripMade} onChange={setTripMade} />
            </Question>
            <Field label={translate('Smayta.cancel.note')} value={note} onChangeText={setNote} maxLength={1000} />
            <BigButton title={translate('Smayta.cancel.sendAnswers')} onPress={send} loading={busy} disabled={!together || !askedBy || !tripMade} />
        </YStack>
    );
};

export default CancelQuestions;
