import React, { useCallback, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Text, YStack } from 'tamagui';
import { BigButton, Card, Field, pickPhoto } from '../components/SmaytaUi';
import { translate as t } from '../utils/localize';
import { driverVerificationCode } from '../utils/driver-access';
import { pickPdf, removePickedPdf } from '../utils/pick-pdf';
import { getSmaytaSessionRevision, smayta, type DriverBankAccounts } from '../utils/smayta-api';

export default function SmaytaBankAccountsScreen() {
    const [data, setData] = useState<DriverBankAccounts | null>(null);
    const [number, setNumber] = useState('');
    const [alias, setAlias] = useState('');
    const [codes, setCodes] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const inFlight = useRef(false);
    const focused = useRef(false);
    const load = async () => {
        const revision = getSmaytaSessionRevision();
        const result = await smayta.driverBankAccounts();
        if (focused.current && revision === getSmaytaSessionRevision()) setData(result);
    };
    const run = async (action: () => Promise<void>) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError(false);
        try { await action(); }
        catch { if (focused.current) setError(true); }
        finally { inFlight.current = false; setBusy(false); }
    };

    useFocusEffect(useCallback(() => {
        focused.current = true;
        void run(load);
        return () => {
            focused.current = false;
            setNumber('');
            setAlias('');
            setCodes({});
            setData(null);
        };
    }, []));

    const masked = (value: string) => '•••• ' + value.replace(/\s/g, '').slice(-4);

    return <ScrollView refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void run(load)} />}>
        <YStack padding="$4" gap="$4">
            {error && <Text accessibilityRole="alert">{t('BankAccounts.error')}</Text>}
            {data && <>
                <Card>
                    <Text>{t('BankAccounts.holder', { name: data.titular })}</Text>
                    <Field label={t(data.pais === 'dz' ? 'BankAccounts.rib' : 'BankAccounts.iban')} value={number} onChangeText={setNumber} autoCapitalize="characters" />
                    <Field label={t('BankAccounts.alias')} value={alias} onChangeText={setAlias} />
                    <BigButton title={t('BankAccounts.add')} loading={busy} disabled={!number.trim()} onPress={() => void run(async () => {
                        await smayta.addDriverBankAccount(number.trim(), alias.trim());
                        setNumber('');
                        setAlias('');
                        await load();
                    })} />
                </Card>
                {data.cuentas.map(account => {
                    const code = driverVerificationCode(codes[account.id]);
                    const replacesPayout = data.cuentas.some(other => other.id !== account.id && other.moneda === account.moneda && other.liquidar);
                    return <Card key={account.id}>
                        <Text fontWeight="bold">{account.alias || account.banco_nombre}</Text>
                        <Text>{masked(account.numero)}</Text>
                        <Text>{t('BankAccounts.' + account.estado)}</Text>
                        {account.motivo && <Text>{account.motivo}</Text>}
                        {account.liquidar && <Text>{t('BankAccounts.active')}</Text>}
                        {account.liquidar_desde && <Text>{t('BankAccounts.scheduled')}</Text>}
                        {account.estado === 'codigo' && <>
                            <Field label={t('BankAccounts.code')} value={codes[account.id] ?? ''} onChangeText={value => setCodes(current => ({ ...current, [account.id]: value }))} keyboardType="number-pad" />
                            <BigButton title={t('BankAccounts.confirm')} disabled={busy || !code} onPress={() => {
                                if (code) void run(async () => {
                                    await smayta.driverBankCode(account.id, code);
                                    setCodes({});
                                    await load();
                                });
                            }} />
                            <BigButton tone="info" title={t('BankAccounts.resend')} disabled={busy} onPress={() => void run(() => smayta.driverBankCode(account.id))} />
                        </>}
                        {(account.estado === 'justificante' || account.estado === 'rechazada') && <BigButton tone="info" disabled={busy} title={t('BankAccounts.upload')} onPress={() => void run(async () => {
                            const revision = getSmaytaSessionRevision();
                            const photo = await pickPhoto({ name: 'justificante' });
                            if (!photo || revision !== getSmaytaSessionRevision() || !focused.current) return;
                            await smayta.uploadDriverBankProof(account.id, photo);
                            await load();
                        })} />}
                        {(account.estado === 'justificante' || account.estado === 'rechazada') && <BigButton tone='info' disabled={busy} title={t('DocumentFiles.choosePdf')} onPress={() => void run(async () => {
                            const revision = getSmaytaSessionRevision();
                            const file = await pickPdf(8);
                            if (!file) return;
                            try {
                                if (revision !== getSmaytaSessionRevision() || !focused.current) return;
                                await smayta.uploadDriverBankProof(account.id, file);
                                await load();
                            } finally { await removePickedPdf(file); }
                        })} />}
                        {account.estado === 'verificada' && !account.liquidar && !account.liquidar_desde && <BigButton disabled={busy} title={t('BankAccounts.select')} onPress={() => {
                            const revision = getSmaytaSessionRevision();
                            Alert.alert(t('BankAccounts.select'), replacesPayout ? t('BankAccounts.wait', { hours: data.espera_horas }) : masked(account.numero), [
                                { text: t('common.cancel'), style: 'cancel' },
                                { text: t('BankAccounts.select'), onPress: () => {
                                    if (focused.current && revision === getSmaytaSessionRevision()) void run(async () => {
                                        await smayta.selectDriverBankAccount(account.id);
                                        await load();
                                    });
                                } },
                            ]);
                        }} />}
                    </Card>;
                })}
            </>}
        </YStack>
    </ScrollView>;
}
