import React from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { Button, Input, Spinner, Text, XStack, YStack, useTheme } from 'tamagui';
import { showActionSheet, resizePhoto } from '../utils';
import { translate } from '../utils/localize';
import { toast } from '../utils/toast';

const toastPhotoError = () => toast.error(translate('LicensePhoto.cameraError'));
import { SmaytaApiError, type PhotoFile } from '../utils/smayta-api';

/** Mensaje para el conductor a partir de un error de la API de Smayta. */
const VEHICLE_ERRORS: Record<string, string> = {
    REVISION_INCOMPLETA: 'incomplete',
    REVISION_PUNTO: 'wrongPoint',
    REVISION_KM: 'kmLower',
    MANTENIMIENTO_FECHA: 'future',
    MANTENIMIENTO_SIGUIENTE: 'nextBefore',
    MANTENIMIENTO_KM: 'nextKm',
    MANTENIMIENTO_MAX: 'max',
    MANTENIMIENTO_NO_ENCONTRADO: 'notFound',
};

export function smaytaErrorMessage(err: unknown): string {
    if (err instanceof SmaytaApiError) {
        if (err.status === 0) return translate('Smayta.errors.network');
        if (err.code === 'email_taken') return translate('Smayta.errors.emailTaken');
        if (err.status === 401) return translate('Smayta.errors.session');
        if (err.status === 409 && err.message === 'session_changed') return translate('Smayta.errors.generic');
        if (err.status === 429) return translate('Smayta.errors.tooMany');
        // NIN argelino (docs/identidad.md del repo de Smayta): la API manda un código.
        if (err.message.startsWith('SMAYTA_DZ_NIN_FALTA')) return translate('Smayta.errors.ninMissing');
        if (err.message.startsWith('SMAYTA_DZ_NIN_')) return translate('Smayta.errors.ninFormat');
        // Revisión y mantenimiento del vehículo (docs/transporte-vehiculo.md del repo de Smayta).
        const vehicle = /^SMAYTA_((?:REVISION|MANTENIMIENTO)_[A-Z_]+)/.exec(err.message);
        if (vehicle && VEHICLE_ERRORS[vehicle[1]]) return translate(`Smayta.vehicleCheck.errors.${VEHICLE_ERRORS[vehicle[1]]}`);
        return err.message;
    }
    return translate('Smayta.errors.generic');
}

/**
 * Hacer una foto o elegirla de la galería, reducida para subirla (las fotos
 * de documentos pueden pesar hasta 5 MB). `front` abre la cámara delantera (selfie).
 */
export function pickPhoto({ name, front = false, cameraOnly = false, source }: { name: string; front?: boolean; cameraOnly?: boolean; source?: 'camera' | 'gallery' }): Promise<PhotoFile | null> {
    return new Promise((resolve) => {
        const handle = async (response: any) => {
            if (response?.errorCode) {
                toastPhotoError();
                return resolve(null);
            }
            const asset = response?.assets?.[0];
            if (!asset?.uri) return resolve(null);
            let uri = asset.uri;
            try {
                uri = await resizePhoto(asset.uri, 1800);
            } catch {
                uri = asset.uri;
            }
            resolve({ uri, name: `${name}.jpg`, type: 'image/jpeg' });
        };
        const camera = async () => {
            try {
                if (Platform.OS === 'android' && await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA) !== PermissionsAndroid.RESULTS.GRANTED) {
                    toastPhotoError();
                    return resolve(null);
                }
                await launchCamera({ mediaType: 'photo', cameraType: front ? 'front' : 'back', saveToPhotos: false, quality: 0.8 }, handle);
            } catch {
                toastPhotoError();
                resolve(null);
            }
        };
        const gallery = () => launchImageLibrary({ mediaType: 'photo', selectionLimit: 1, quality: 0.8 }, handle).catch(() => { toastPhotoError(); resolve(null); });
        if (cameraOnly || source === 'camera') { void camera(); return; }
        if (source === 'gallery') { void gallery(); return; }
        const options = [translate('Smayta.photo.camera'), translate('Smayta.photo.gallery'), translate('common.cancel')];
        showActionSheet({
            options,
            cancelButtonIndex: 2,
            onSelect: (index) => {
                if (index === 0) return camera();
                if (index === 1) return gallery();
                resolve(null);
            },
        });
    });
}

export const Field = ({ label, hint, ...props }: { label: string; hint?: string } & React.ComponentProps<typeof Input>) => (
    <YStack space='$1'>
        <Text color='$textSecondary' fontSize='$3' fontWeight='bold'>
            {label}
        </Text>
        <Input size='$5' bg='$surface' color='$textPrimary' borderColor='$borderColor' {...props} />
        {!!hint && (
            <Text color='$textSecondary' fontSize='$2'>
                {hint}
            </Text>
        )}
    </YStack>
);

export const BigButton = ({
    title,
    onPress,
    loading = false,
    disabled = false,
    tone = 'success',
    testID,
}: {
    title: string;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
    tone?: 'primary' | 'success' | 'info' | 'error';
    testID?: string;
}) => {
    const theme = useTheme();
    return (
        <Button height={56} bg={`$${tone}`} borderWidth={1} borderColor={`$${tone}Border`} onPress={onPress} disabled={disabled || loading} opacity={disabled ? 0.5 : 1} testID={testID}>
            {loading && (
                <Button.Icon>
                    <Spinner color={theme[`${tone}Text`]?.val} />
                </Button.Icon>
            )}
            <Button.Text color={`$${tone}Text`} fontSize='$5' fontWeight='bold'>
                {title}
            </Button.Text>
        </Button>
    );
};

export const Card = ({ children, tone }: { children: React.ReactNode; tone?: 'warning' | 'info' | 'success' | 'error' }) => (
    <YStack borderWidth={1} borderColor={tone ? `$${tone}Border` : '$borderColor'} bg={tone ? `$${tone}` : '$surface'} borderRadius='$4' p='$3' space='$2'>
        {children}
    </YStack>
);

export const Chips = <T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) => (
    <XStack flexWrap='wrap' gap='$2'>
        {options.map((o) => (
            <Button
                key={o.value}
                size='$4'
                bg={value === o.value ? '$primary' : '$surface'}
                borderWidth={1}
                borderColor={value === o.value ? '$primary' : '$borderColor'}
                onPress={() => onChange(o.value)}
            >
                <Button.Text color={value === o.value ? '$white' : '$textPrimary'} fontWeight='bold'>
                    {o.label}
                </Button.Text>
            </Button>
        ))}
    </XStack>
);
