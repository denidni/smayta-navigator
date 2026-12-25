import { useNavigation } from '@react-navigation/native';
import { Image, Text, YStack, XStack, Separator, useTheme } from 'tamagui';
import { titleize } from 'inflected';
import { SectionHeader, SectionInfoLine } from '../components/Content';

import { translate } from '../utils/localize';
const EntityScreen = ({ route }) => {
    const theme = useTheme();
    const navigation = useNavigation();
    const params = route.params ?? {};
    const entity = params.entity;
    const waypoint = params.waypoint;
    const measures = [entity.length, entity.width, entity.height];

    return (
        <YStack flex={1} bg='$background'>
            <YStack alignItems='center' justifyContent='center' py='$2' mb='$2'>
                <Image source={{ uri: entity.photo_url }} style={{ width: 100, height: 100 }} />
            </YStack>
            <XStack alignItems='center' justifyContent='center' py='$2' space='$4' mb='$3'>
                <Image source={{ uri: `data:image/png;base64,${entity.tracking_number.qr_code}` }} bg='$white' padding='$1' width={80} height={80} borderRadius='$1' />
                <Image source={{ uri: `data:image/png;base64,${entity.tracking_number.barcode}` }} bg='$white' padding='$1' width={190} height={80} borderRadius='$1' />
            </XStack>
            <SectionHeader title={translate('EntityScreen.details')} />
            <YStack py='$4'>
                <SectionInfoLine title={translate('EntityScreen.id')} value={entity.id} />
                <Separator />
                <SectionInfoLine title={translate('EntityScreen.internalId')} value={entity.internal_id} />
                <Separator />
                <SectionInfoLine title={translate('EntityScreen.trackingNumber')} value={entity.tracking_number.tracking_number} />
                <Separator />
                <SectionInfoLine title={translate('EntityScreen.sku')} value={entity.sku ?? '—'} />
                <Separator />
                <SectionInfoLine title={translate('EntityScreen.type')} value={entity.type && entity.type !== 'entity' ? titleize(entity.type) : '—'} />
                <Separator />
                <SectionInfoLine
                    title={translate('EntityScreen.dimensionsLXWXH')}
                    value={measures.some(Number) ? `${measures.map((n) => n ?? 0).join(' x ')} ${entity.dimensions_unit ?? ''}`.trim() : '—'}
                />
                <Separator />
                <SectionInfoLine title={translate('EntityScreen.weight')} value={Number(entity.weight) ? `${entity.weight} ${entity.weight_unit ?? ''}`.trim() : '—'} />
            </YStack>
        </YStack>
    );
};

export default EntityScreen;
