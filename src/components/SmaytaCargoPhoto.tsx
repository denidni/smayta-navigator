import React, { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'react-native';
import { Button, Text, YStack } from 'tamagui';
import { useLanguage } from '../contexts/LanguageContext';
import { loadPrivateCargoPhoto, SmaytaApiError } from '../utils/smayta-api';

/** Solo hay una imagen en memoria mientras se consulta el viaje activo. */
export default function SmaytaCargoPhoto({ tripId }: { tripId: string }) {
    const { t } = useLanguage();
    const [uri, setUri] = useState<string>();
    const [error, setError] = useState<string>();
    const [busy, setBusy] = useState(false);
    const sequence = useRef(0);
    useFocusEffect(useCallback(() => () => {
        sequence.current++;
        setUri(undefined);
        setError(undefined);
        setBusy(false);
    }, [tripId]));
    const load = async () => {
        if (busy) return;
        const id = ++sequence.current;
        setBusy(true);
        setError(undefined);
        try {
            const photo = await loadPrivateCargoPhoto(tripId);
            if (sequence.current === id) setUri(photo);
        } catch (e) {
            if (sequence.current === id) setError(t(e instanceof SmaytaApiError && e.status === 401 ? 'Smayta.cargoPhoto.account' : 'Smayta.cargoPhoto.unavailable'));
        } finally {
            if (sequence.current === id) setBusy(false);
        }
    };
    return <YStack gap="$2" padding="$3">
        {uri ? <Image source={{ uri }} resizeMode="contain" style={{ width: '100%', height: 210 }} accessibilityLabel={t('Smayta.cargoPhoto.view')} /> : <Button onPress={() => void load()} disabled={busy}>{t('Smayta.cargoPhoto.view')}</Button>}
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </YStack>;
}
