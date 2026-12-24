import React, { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Text, XStack, YStack } from 'tamagui';
import { askPermission, PERMISSION_KEYS, readPermission, type PermissionKey, type PermissionState } from '../utils/device-permissions';
import { useRefreshOnReturn } from '../hooks/use-refresh-on-return';
import { translate } from '../utils/localize';

const t = (key: string, vars?: object) => translate(`Smayta.permissions.${key}`, vars);

/** Los permisos del teléfono que usa la app: para qué es cada uno, si está dado y cómo cambiarlo. */
const SmaytaPermissionsScreen = () => {
    const [states, setStates] = useState<Partial<Record<PermissionKey, PermissionState>>>({});
    /** Android solo dice que un permiso está bloqueado al pedirlo; al consultarlo, siempre «sin permitir». */
    const blocked = useRef<Set<PermissionKey>>(new Set());

    const load = useCallback(async () => {
        const read = await Promise.all(PERMISSION_KEYS.map(async (key) => [key, await readPermission(key).catch(() => 'unavailable' as const)] as const));
        setStates(Object.fromEntries(read.map(([key, state]) => [key, state === 'denied' && blocked.current.has(key) ? 'blocked' : state])));
    }, []);
    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );
    // Al volver de los ajustes del teléfono puede haber cambiado.
    useRefreshOnReturn(load);

    const act = async (key: PermissionKey) => {
        if (states[key] === 'denied') {
            const result = await askPermission(key).catch(() => undefined);
            if (result === 'blocked') blocked.current.add(key);
            await load();
            // El teléfono ya no lo pregunta: solo se puede cambiar en sus ajustes.
            if (result !== 'blocked') return;
        }
        await Linking.openSettings();
    };

    return (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
            <YStack gap='$4'>
                <Text color='$textPrimary' fontSize='$4'>
                    {t('intro')}
                </Text>
                <YStack>
                    {PERMISSION_KEYS.map((key) => {
                        const state = states[key];
                        const name = t(`${key}.name`);
                        return (
                            <YStack key={key} py='$3' gap='$1' borderBottomWidth={1} borderColor='$borderColor' testID={`permission-${key}`}>
                                <XStack justifyContent='space-between' gap='$3' accessible>
                                    <Text color='$textPrimary' fontSize='$5' fontWeight='bold' flex={1}>
                                        {name}
                                    </Text>
                                    {!!state && (
                                        <Text color='$textPrimary' fontSize='$4' fontWeight='bold'>
                                            {t(`state.${state}`)}
                                        </Text>
                                    )}
                                </XStack>
                                <Text color='$textSecondary' fontSize='$4'>
                                    {t(`${key}.why`)}
                                </Text>
                                {!!state && state !== 'unavailable' && (
                                    <Pressable
                                        onPress={() => act(key)}
                                        accessibilityRole='button'
                                        accessibilityLabel={t(state === 'denied' ? 'allowLabel' : 'settingsLabel', { name })}
                                        testID={`act-${key}`}
                                    >
                                        <YStack minHeight={48} justifyContent='center'>
                                            <Text color='$textPrimary' fontSize='$4' fontWeight='bold' textDecorationLine='underline'>
                                                {t(state === 'denied' ? 'allow' : 'settings')}
                                            </Text>
                                        </YStack>
                                    </Pressable>
                                )}
                            </YStack>
                        );
                    })}
                </YStack>
            </YStack>
        </ScrollView>
    );
};

export default SmaytaPermissionsScreen;
