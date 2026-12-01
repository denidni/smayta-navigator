import React, { useEffect, useState } from 'react';
import { Button, Separator, Spinner, Text, XStack, YStack } from 'tamagui';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';
import { botonesSociales, entrarConProveedor, NOMBRE, type Proveedor } from '../utils/smayta-social';

const ERRORES = ['apagado', 'caducado', 'sin_correo', 'conectar', 'ya_conectada', 'menor'];

/** Qué decir si algo sale mal. */
export const textoErrorSocial = (error: string) => translate(`Smayta.social.errors.${ERRORES.includes(error) ? error : 'fallo'}`);

/**
 * «Continuar con Apple / Google / Facebook» debajo de entrar con correo. Es la
 * misma cuenta de Smayta. Solo salen los que tiene encendidos el servidor del país.
 */
const SmaytaSocialLogin = ({ onDone }: { onDone: () => void }) => {
    const [proveedores, setProveedores] = useState<Proveedor[]>([]);
    const [busy, setBusy] = useState<Proveedor | null>(null);

    useEffect(() => {
        let vivo = true;
        botonesSociales().then((p) => vivo && setProveedores(p));
        return () => {
            vivo = false;
        };
    }, []);
    if (!proveedores.length) return null;

    const entrar = async (p: Proveedor) => {
        setBusy(p);
        try {
            const r = await entrarConProveedor(p);
            if (!r) return;
            if ('error' in r) {
                toast.error(textoErrorSocial(r.error));
                return;
            }
            onDone();
        } catch {
            toast.error(textoErrorSocial('fallo'));
        } finally {
            setBusy(null);
        }
    };

    return (
        <YStack space='$3'>
            <XStack alignItems='center' space='$2'>
                <Separator />
                <Text color='$textSecondary'>{translate('Smayta.social.or')}</Text>
                <Separator />
            </XStack>
            {proveedores.map((p) => (
                <Button
                    key={p}
                    height={52}
                    bg={p === 'apple' ? '#000' : '#fff'}
                    borderWidth={1}
                    borderColor={p === 'apple' ? '#000' : '#A3A3A3'}
                    disabled={Boolean(busy)}
                    opacity={busy && busy !== p ? 0.5 : 1}
                    onPress={() => entrar(p)}
                >
                    {busy === p && (
                        <Button.Icon>
                            <Spinner color={p === 'apple' ? '#fff' : '#111'} />
                        </Button.Icon>
                    )}
                    <Button.Text color={p === 'apple' ? '#fff' : '#111'} fontSize='$5' fontWeight='600'>
                        {translate('Smayta.social.continueWith', { provider: NOMBRE[p] })}
                    </Button.Text>
                </Button>
            ))}
            <Text color='$textSecondary' fontSize='$3' textAlign='center'>
                {translate('Smayta.social.sameAccount')}
            </Text>
        </YStack>
    );
};

export default SmaytaSocialLogin;
