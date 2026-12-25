import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView } from 'react-native';
import { Text, YStack } from 'tamagui';
import useAppTheme from '../hooks/use-app-theme';
import { onActionSheet, type ActionSheetRequest } from '../utils/action-sheet';

/**
 * Lista de opciones en Android. El aviso del sistema solo enseña tres botones:
 * con cuatro idiomas se perdían el último y «Cancelar».
 */
const ActionSheetHost = () => {
    const { isDarkMode } = useAppTheme();
    const [request, setRequest] = useState<ActionSheetRequest | null>(null);

    useEffect(() => onActionSheet(setRequest), []);

    if (!request) return null;
    const { title, message, options, cancelButtonIndex, destructiveButtonIndex, onSelect } = request;

    const choose = (index?: number) => {
        setRequest(null);
        if (index !== undefined) onSelect?.(index);
    };
    const cancel = () => choose(cancelButtonIndex);
    // `$errorText` es un rosa pálido para fondos rojos: en claro no se leería.
    const colorOf = (index: number) => {
        if (index === destructiveButtonIndex) return isDarkMode ? '$errorText' : '$red-700';
        return index === cancelButtonIndex ? '$textSecondary' : '$textPrimary';
    };

    return (
        <Modal visible transparent animationType='fade' onRequestClose={cancel} statusBarTranslucent>
            <Pressable testID='action-sheet-backdrop' onPress={cancel} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.5)' }}>
                {/* Tocar el título o el margen no cierra la lista. */}
                <Pressable accessible={false} style={{ maxHeight: '80%' }}>
                    <YStack bg='$background' borderTopLeftRadius='$6' borderTopRightRadius='$6' pt='$3' pb='$6' maxHeight='100%'>
                        {(!!title || !!message) && (
                            <YStack px='$4' py='$2' space='$1'>
                                {!!title && (
                                    <Text color='$textPrimary' fontSize={16} fontWeight='bold'>
                                        {title}
                                    </Text>
                                )}
                                {!!message && (
                                    <Text color='$textSecondary' fontSize={14}>
                                        {message}
                                    </Text>
                                )}
                            </YStack>
                        )}
                        <ScrollView>
                            {options.map((option, index) => (
                                <Pressable
                                    key={index}
                                    accessibilityRole='button'
                                    testID={`action-sheet-${index}`}
                                    onPress={() => choose(index)}
                                >
                                    {/* Al pulsar cambia el fondo, no la opacidad: el texto se sigue leyendo. */}
                                    {({ pressed }) => (
                                        <YStack minHeight={52} justifyContent='center' px={18} bg={pressed ? '$surface' : '$background'}>
                                            <Text color={pressed && index === cancelButtonIndex ? '$textPrimary' : colorOf(index)} fontSize={17}>
                                                {option}
                                            </Text>
                                        </YStack>
                                    )}
                                </Pressable>
                            ))}
                        </ScrollView>
                    </YStack>
                </Pressable>
            </Pressable>
        </Modal>
    );
};

export default ActionSheetHost;
