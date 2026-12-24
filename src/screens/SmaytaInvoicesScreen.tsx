import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Spinner, Text, XStack, YStack } from 'tamagui';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { formatMoney } from '../utils/smayta-order';
import { smayta, getSmaytaToken, type DriverInvoices } from '../utils/smayta-api';
import { BigButton, Card, smaytaErrorMessage } from '../components/SmaytaUi';

/**
 * «Mis facturas»: las que el conductor con el sello «Profesional verificado»
 * hace al cliente en Argelia. Smayta las crea al entregar el viaje; aquí se
 * abren o se envían en PDF. Sin el sello no se entra desde ningún sitio.
 */
const SmaytaInvoicesScreen = () => {
    const navigation = useNavigation();
    const [list, setList] = useState<DriverInvoices | null>(null);
    const [loading, setLoading] = useState(false);
    const [more, setMore] = useState(false);
    const [opening, setOpening] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!getSmaytaToken()) {
            navigation.navigate('SmaytaAccount');
            return;
        }
        setLoading(true);
        try {
            setList(await smayta.facturas());
        } catch (err) {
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

    const loadMore = async () => {
        const last = list?.facturas[list.facturas.length - 1]?.id;
        if (!last) return;
        setMore(true);
        try {
            const next = await smayta.facturas(last);
            // Si la lista se recargó mientras llegaba, esta página ya no sigue a la que se ve.
            setList((l) => (l && l.facturas[l.facturas.length - 1]?.id === last ? { facturas: [...l.facturas, ...next.facturas], more: next.more } : l));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            setMore(false);
        }
    };

    const open = async (id: string) => {
        setOpening(id);
        let path: string | null = null;
        try {
            const pdf = await smayta.facturaPdf(id);
            path = `${RNFS.CachesDirectoryPath}/${pdf.filename.replace(/[^\w.-]+/g, '-')}`;
            await RNFS.writeFile(path, pdf.data, 'base64');
            await Share.open({ url: `file://${path}`, type: 'application/pdf', failOnCancel: false });
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        } finally {
            if (path) await RNFS.unlink(path).catch(() => undefined);
            setOpening(null);
        }
    };

    if (!list && loading) {
        return (
            <YStack flex={1} alignItems='center' justifyContent='center'>
                <Spinner />
            </YStack>
        );
    }

    return (
        <ScrollView style={{ flex: 1 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
            <YStack p='$4' space='$4'>
                <Text color='$textSecondary'>{translate('Smayta.invoices.hint')}</Text>
                {list?.facturas.length === 0 && <Text color='$textPrimary'>{translate('Smayta.invoices.empty')}</Text>}
                {list?.facturas.map((f) => (
                    <Card key={f.id}>
                        <XStack justifyContent='space-between'>
                            <Text color='$textPrimary' fontWeight='bold'>
                                {f.number}
                            </Text>
                            <Text color='$textPrimary' fontWeight='bold'>
                                {formatMoney(f.total, f.currency_code.toUpperCase())}
                            </Text>
                        </XStack>
                        <Text color='$textPrimary'>
                            {f.date.split('-').reverse().join('/')} · {f.route}
                        </Text>
                        <Text color='$textSecondary'>{translate('Smayta.invoices.customer', { name: f.customer })}</Text>
                        <BigButton tone='info' title={translate('Smayta.invoices.open')} onPress={() => open(f.id)} loading={opening === f.id} disabled={opening !== null && opening !== f.id} />
                    </Card>
                ))}
                {list?.more && <BigButton tone='info' title={translate('Smayta.invoices.more')} onPress={loadMore} loading={more} />}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaInvoicesScreen;
