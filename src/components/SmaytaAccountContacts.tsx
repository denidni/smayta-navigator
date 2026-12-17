import React, { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Input, Text, YStack } from 'tamagui';
import { translate as t } from '../utils/localize';
import { driverVerificationCode } from '../utils/driver-access';
import { getSmaytaSessionRevision, smayta, smaytaWebCountry, type AccountContacts, type ContactDestination } from '../utils/smayta-api';
import { BigButton, Card } from './SmaytaUi';

export default function SmaytaAccountContacts() {
    const [status, setStatus] = useState<AccountContacts | null>(null);
    const [pending, setPending] = useState<ContactDestination | null>(null);
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const inFlight = useRef(false);

    useFocusEffect(useCallback(() => {
        let active = true;
        const revision = getSmaytaSessionRevision();
        void smayta.accountContacts().then(result => {
            if (active && revision === getSmaytaSessionRevision()) setStatus(result);
        }).catch(() => {
            if (active && revision === getSmaytaSessionRevision()) setError(true);
        });
        return () => { active = false; };
    }, []));

    const act = async (action: () => Promise<void>) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError(false);
        try { await action(); }
        catch { setError(true); }
        finally { inFlight.current = false; setBusy(false); }
    };

    const send = (destination: ContactDestination) => void act(async () => {
        const revision = getSmaytaSessionRevision();
        await smayta.sendContactCode(destination);
        if (revision !== getSmaytaSessionRevision()) return;
        setValue('');
        setPending(destination);
    });
    const code = driverVerificationCode(value);
    const confirm = () => {
        if (!pending || !code) return;
        void act(async () => {
            const revision = getSmaytaSessionRevision();
            const result = await smayta.confirmContact(pending, code);
            if (!result.confirmado) throw new Error('contact_not_confirmed');
            const updated = await smayta.accountContacts();
            if (revision !== getSmaytaSessionRevision()) return;
            setStatus(updated);
            setPending(null);
            setValue('');
        });
    };

    return <Card>
        <Text accessibilityRole="header" fontWeight="bold">{t('AccountContacts.title')}</Text>
        {status && <>
            <YStack gap="$2">
                <Text>{t('AccountContacts.email')} · {t(status.correo.confirmado ? 'AccountContacts.verified' : 'AccountContacts.unverified')}</Text>
                {status.correo.email && !status.correo.confirmado && <BigButton tone="info" title={t('AccountContacts.send')} disabled={busy} onPress={() => send({ canal: 'correo' })} />}
            </YStack>
            <YStack gap="$2">
                <Text>{t('AccountContacts.phone')} · {t(status.confirmado ? 'AccountContacts.verified' : 'AccountContacts.unverified')}</Text>
                {!status.confirmado && !status.activo && <Text>{t('AccountContacts.phoneUnavailable')}</Text>}
                {status.activo && status.telefono && !status.confirmado && <BigButton tone="info" title={t('AccountContacts.send')} disabled={busy} onPress={() => send({ telefono: status.telefono!, pais: smaytaWebCountry() })} />}
            </YStack>
        </>}
        {pending && <YStack gap="$2">
            <Text>{t('canal' in pending ? 'AccountContacts.email' : 'AccountContacts.phone')}</Text>
            <Input accessibilityLabel={t('AccountContacts.code')} placeholder={t('AccountContacts.code')} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" value={value} onChangeText={setValue} maxLength={6} editable={!busy} />
            <BigButton tone="primary" title={t('AccountContacts.confirm')} disabled={!code} loading={busy} onPress={confirm} />
        </YStack>}
        {error && <Text accessibilityRole="alert">{t('AccountContacts.error')}</Text>}
    </Card>;
}
