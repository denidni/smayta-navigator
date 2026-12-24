import React, { useState } from 'react';
import { Pressable, ScrollView } from 'react-native';
import { Text, XStack, YStack } from 'tamagui';
import { useAuth } from '../contexts/AuthContext';
import useDriving from '../hooks/use-driving';
import { translate } from '../utils/localize';
import { cleanPhone, MAX_CONTACTS, saveContacts, useContacts, validPhone } from '../utils/smayta-safety';
import { BigButton, Field } from '../components/SmaytaUi';

const t = (key: string, vars?: object) => translate(`Smayta.safety.${key}`, vars);

/** Contactos de emergencia: se guardan solo en este teléfono y no se mandan a Smayta. */
const SmaytaContactsScreen = () => {
    const { driver } = useAuth() as any;
    const driverId = driver?.id ?? 'anon';
    const contacts = useContacts(driverId);
    const driving = useDriving();
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [problem, setProblem] = useState<string | null>(null);

    const add = () => {
        const clean = cleanPhone(phone);
        if (!name.trim()) return setProblem(t('nameMissing'));
        if (!validPhone(phone)) return setProblem(t('phoneInvalid'));
        if (contacts.some((c) => c.phone === clean)) return setProblem(t('phoneRepeated'));
        saveContacts(driverId, [...contacts, { name: name.trim().slice(0, 60), phone: clean }]);
        setName('');
        setPhone('');
        setProblem(null);
    };

    return (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps='handled'>
            <YStack gap='$5'>
                <Text color='$textPrimary' fontSize='$4'>
                    {t('contactsHint', { max: MAX_CONTACTS })}
                </Text>
                {contacts.length > 0 && (
                    <YStack>
                        {contacts.map((contact) => (
                            <XStack key={contact.phone} minHeight={64} alignItems='center' gap='$3' borderBottomWidth={1} borderColor='$borderColor'>
                                <YStack flex={1}>
                                    <Text color='$textPrimary' fontSize='$5' fontWeight='bold'>
                                        {contact.name}
                                    </Text>
                                    <Text color='$textSecondary' fontSize='$4' style={{ writingDirection: 'ltr' }}>
                                        {contact.phone}
                                    </Text>
                                </YStack>
                                <Pressable
                                    onPress={() =>
                                        saveContacts(
                                            driverId,
                                            contacts.filter((c) => c.phone !== contact.phone)
                                        )
                                    }
                                    accessibilityRole='button'
                                    accessibilityLabel={t('removeContact', { name: contact.name })}
                                    testID={`remove-${contact.phone}`}
                                >
                                    <YStack minHeight={48} px='$3' justifyContent='center'>
                                        <Text color='$textPrimary' fontSize='$4' textDecorationLine='underline'>
                                            {t('remove')}
                                        </Text>
                                    </YStack>
                                </Pressable>
                            </XStack>
                        ))}
                    </YStack>
                )}
                {driving ? (
                    <Text color='$textPrimary' fontSize='$5' fontWeight='bold' accessibilityLiveRegion='polite'>
                        {t('driving')}
                    </Text>
                ) : (
                    contacts.length < MAX_CONTACTS && (
                        <YStack gap='$3'>
                            <Field label={t('name')} value={name} onChangeText={setName} autoComplete='off' maxLength={60} accessibilityLabel={t('name')} testID='contact-name' />
                            <Field
                                label={t('phone')}
                                value={phone}
                                onChangeText={setPhone}
                                keyboardType='phone-pad'
                                autoComplete='off'
                                maxLength={24}
                                accessibilityLabel={t('phone')}
                                testID='contact-phone'
                            />
                            {!!problem && (
                                <Text color='$errorBorder' fontSize='$4' fontWeight='bold' accessibilityLiveRegion='assertive' testID='contact-problem'>
                                    {problem}
                                </Text>
                            )}
                            <BigButton title={t('saveContact')} onPress={add} />
                        </YStack>
                    )
                )}
            </YStack>
        </ScrollView>
    );
};

export default SmaytaContactsScreen;
