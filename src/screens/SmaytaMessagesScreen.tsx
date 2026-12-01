import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Button, Spinner, Text, TextArea, XStack, YStack } from 'tamagui';
import { getLocale, translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { getSmaytaToken, smayta, SmaytaApiError, type SmaytaChat, type SmaytaChatOpen } from '../utils/smayta-api';
import { Card, smaytaErrorMessage } from '../components/SmaytaUi';

const INTL_LOCALE = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };
const when = (iso: string) => new Intl.DateTimeFormat(INTL_LOCALE[getLocale()] ?? 'es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

/** «Cerrada»/«abierta de nuevo»: se guarda como JSON `{ e }` y se escribe en el idioma de la app. */
const systemText = (texto: string) => {
    try {
        const a = JSON.parse(texto) as { e?: string };
        if (a.e === 'cerrada' || a.e === 'abierta') return translate(`Smayta.messages.system.${a.e}`);
    } catch {
        // Texto normal.
    }
    return texto;
};

/**
 * «Mensajes de Smayta»: conversaciones que el equipo de Smayta abre con el
 * conductor (docs/chat-smayta.md en el repo de Smayta). Solo Smayta las
 * empieza; el conductor las lee y contesta mientras estén abiertas. Son las
 * mismas que ve en «Mis mensajes» de la web con su cuenta.
 */
const SmaytaMessagesScreen = () => {
    const navigation = useNavigation();
    const [chats, setChats] = useState<SmaytaChat[] | null>(null);
    const [open, setOpen] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
        if (!getSmaytaToken()) {
            navigation.navigate('SmaytaAccount', { goal: 'messages' });
            return;
        }
        setLoading(true);
        try {
            setChats((await smayta.smaytaChats()).chats);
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

    if (open) return <Conversation id={open} onBack={() => (setOpen(null), load())} />;

    return (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
            <Text color='$textSecondary'>{translate('Smayta.messages.hint')}</Text>
            {chats && !chats.length && (
                <Card>
                    <Text color='$textSecondary'>{translate('Smayta.messages.empty')}</Text>
                </Card>
            )}
            {chats?.map((c) => (
                <Pressable key={c.id} onPress={() => setOpen(c.id)}>
                    <Card tone={c.sin_leer > 0 ? 'info' : undefined}>
                        <XStack justifyContent='space-between' alignItems='center' gap='$2'>
                            <Text color='$textPrimary' fontWeight={c.sin_leer > 0 ? 'bold' : 'normal'} flex={1} numberOfLines={2}>
                                {c.asunto}
                            </Text>
                            {c.sin_leer > 0 && (
                                <Text color='$infoText' fontWeight='bold'>
                                    {c.sin_leer}
                                </Text>
                            )}
                        </XStack>
                        <Text color='$textSecondary' fontSize='$2'>
                            {when(c.ultimo_at)}
                            {c.estado === 'cerrada' ? ` · ${translate('Smayta.messages.closed')}` : ''}
                        </Text>
                    </Card>
                </Pressable>
            ))}
        </ScrollView>
    );
};

const Conversation = ({ id, onBack }: { id: string; onBack: () => void }) => {
    const [data, setData] = useState<SmaytaChatOpen | null>(null);
    const [text, setText] = useState('');
    const [sending, setSending] = useState(false);
    const scroll = useRef<ScrollView>(null);

    const load = useCallback(async () => {
        try {
            setData(await smayta.smaytaChat(id));
        } catch (err) {
            toast.error(smaytaErrorMessage(err));
        }
    }, [id]);

    useEffect(() => {
        load();
        const every = setInterval(load, 15_000);
        return () => clearInterval(every);
    }, [load]);

    const send = async () => {
        if (!text.trim() || sending) return;
        setSending(true);
        try {
            setData(await smayta.smaytaChatReply(id, text.trim()));
            setText('');
        } catch (err) {
            const closed = err instanceof SmaytaApiError && /SMAYTA_CHAT_CERRADA/.test(err.message);
            toast.error(closed ? translate('Smayta.messages.closedHint') : smaytaErrorMessage(err));
            if (closed) load();
        } finally {
            setSending(false);
        }
    };

    const chat = data?.chat;
    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
            <YStack px='$4' pt='$3' pb='$2' space='$1'>
                <Pressable onPress={onBack}>
                    <Text color='$primary'>← {translate('Smayta.messages.back')}</Text>
                </Pressable>
                <Text color='$textPrimary' fontSize='$6' fontWeight='bold'>
                    {chat?.asunto ?? ''}
                </Text>
            </YStack>
            <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 10 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
                {!data && <Spinner />}
                {data?.mensajes.map((m) =>
                    m.de === 'sistema' ? (
                        <Text key={m.id} color='$textSecondary' fontSize='$2' textAlign='center'>
                            {systemText(m.texto)}
                        </Text>
                    ) : (
                        <YStack key={m.id} alignItems={m.de === 'ellos' ? 'flex-end' : 'flex-start'} space='$1'>
                            <Text color='$textSecondary' fontSize='$2'>
                                {m.de === 'smayta' ? `${m.nombre ?? 'Smayta'} · Smayta` : translate('Smayta.messages.you')}
                            </Text>
                            <YStack maxWidth='85%' bg={m.de === 'ellos' ? '$info' : '$surface'} borderWidth={1} borderColor='$borderColor' borderRadius='$4' p='$3' space='$1'>
                                {!!m.texto && <Text color={m.de === 'ellos' ? '$infoText' : '$textPrimary'}>{m.texto}</Text>}
                                {m.adjuntos.map((a) => (
                                    <Text key={a.id} color='$textSecondary' fontSize='$2'>
                                        📎 {a.name}
                                    </Text>
                                ))}
                                {m.adjuntos.length > 0 && (
                                    <Text color='$textSecondary' fontSize='$1'>
                                        {translate('Smayta.messages.filesOnWeb')}
                                    </Text>
                                )}
                            </YStack>
                            <Text color='$textSecondary' fontSize='$1'>
                                {when(m.created_at)}
                            </Text>
                        </YStack>
                    )
                )}
            </ScrollView>
            {chat?.estado === 'cerrada' ? (
                <YStack p='$4'>
                    <Text color='$textSecondary'>{translate('Smayta.messages.closedHint')}</Text>
                </YStack>
            ) : (
                chat && (
                    <XStack p='$3' gap='$2' alignItems='flex-end' borderTopWidth={1} borderColor='$borderColor'>
                        <TextArea flex={1} value={text} onChangeText={setText} placeholder={translate('Smayta.messages.reply')} maxLength={4000} bg='$surface' color='$textPrimary' borderColor='$borderColor' />
                        <Button bg='$success' onPress={send} disabled={sending || !text.trim()} opacity={sending || !text.trim() ? 0.5 : 1}>
                            <Button.Text color='$successText' fontWeight='bold'>
                                {translate('Smayta.messages.send')}
                            </Button.Text>
                        </Button>
                    </XStack>
                )
            )}
        </KeyboardAvoidingView>
    );
};

export default SmaytaMessagesScreen;
