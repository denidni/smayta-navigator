import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { Button, Text, XStack, YStack, useTheme } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faArrowsToDot, faBoxOpen, faCar, faCompress, faExpand, faHouseFlag } from '@fortawesome/free-solid-svg-icons';
import useAppTheme from '../hooks/use-app-theme';
import { translate } from '../utils/localize';
import { TRAFFIC_COLORS, routePoints, toMapPoints, type MapPoint, type OfferRoute, type TrafficSpeed } from '../utils/offer-route';

type Props = {
    driver: MapPoint | null;
    pickup: MapPoint | null;
    dropoff: MapPoint | null;
    /** null: no hay ruta (se ven solo los puntos). */
    route: OfferRoute | null;
    expanded: boolean;
    onToggle: () => void;
};

const LEGEND: { speed: TrafficSpeed; label: string }[] = [
    { speed: 'normal', label: 'Smayta.offer.trafficNormal' },
    { speed: 'slow', label: 'Smayta.offer.trafficSlow' },
    { speed: 'jam', label: 'Smayta.offer.trafficJam' },
];

const Pin = ({ icon }: { icon: any }) => (
    <YStack width={34} height={34} borderRadius={17} bg='#111827' borderWidth={2} borderColor='#ffffff' alignItems='center' justifyContent='center'>
        <FontAwesomeIcon icon={icon} color='#ffffff' size={15} />
    </YStack>
);

const MapButton = ({ icon, label, onPress, testID }: { icon: any; label: string; onPress: () => void; testID: string }) => {
    const theme = useTheme();
    return (
        <Button
            width={48}
            height={48}
            p={0}
            borderRadius={24}
            bg={theme.background?.val}
            borderWidth={1}
            borderColor={theme.borderColor?.val}
            onPress={onPress}
            accessibilityRole='button'
            accessibilityLabel={label}
            testID={testID}
        >
            <FontAwesomeIcon icon={icon} color={theme.textPrimary?.val} size={18} />
        </Button>
    );
};

/**
 * Mapa de la oferta: el coche, la recogida y la entrega, con la ruta pintada
 * según el tráfico. Se mueve y se amplía con los dedos. Al hacerlo grande es el
 * mismo mapa (no se vuelve a cargar).
 */
const OfferMap = ({ route, expanded, onToggle, ...places }: Props) => {
    const theme = useTheme();
    const { isDarkMode } = useAppTheme();
    const map = useRef<MapView>(null);
    const ready = useRef(false);
    // En un móvil pequeño el mapa queda bajo: la leyenda de colores taparía los puntos y sale solo al ampliarlo.
    const [low, setLow] = useState(false);
    const legend = !!route && (!low || !route.traffic);
    // La cuenta atrás repinta varias veces por segundo: con los mismos puntos no se vuelve a encuadrar (se perdería el zoom del conductor).
    const placesKey = JSON.stringify([places.driver, places.pickup, places.dropoff]);
    const [driver, pickup, dropoff] = useMemo(() => JSON.parse(placesKey) as (MapPoint | null)[], [placesKey]);
    const legs = useMemo(
        () =>
            [route?.to_pickup, route?.trip].map((leg, n) => ({
                // Hasta la recogida, más fina: se distingue del viaje.
                width: n === 0 ? 4 : 6,
                segments: (leg?.segments ?? []).map((s) => ({ color: TRAFFIC_COLORS[s.speed], points: toMapPoints(s.points) })),
            })),
        [route]
    );

    const fit = useCallback(() => {
        const points = [driver, pickup, dropoff, ...routePoints(route)].filter(Boolean) as MapPoint[];
        if (!ready.current || !points.length) return;
        // En un mapa bajo, los márgenes normales no dejan sitio y la ruta saldría diminuta.
        map.current?.fitToCoordinates(points, { edgePadding: { top: low ? (legend ? 54 : 24) : 64, right: low ? 72 : 56, bottom: low ? 22 : 32, left: 40 }, animated: true });
    }, [driver, pickup, dropoff, route, low, legend]);
    const latestFit = useRef(fit);
    latestFit.current = fit;

    useEffect(fit, [fit]);

    const first = pickup ?? dropoff ?? driver;
    if (!first) return null;

    return (
        <YStack flex={1} overflow='hidden' bg={theme.surface?.val} testID='offer-map' accessibilityLabel={translate('Smayta.offer.mapLabel')}>
            <MapView
                ref={map}
                style={StyleSheet.absoluteFill}
                initialRegion={{ ...first, latitudeDelta: 0.05, longitudeDelta: 0.05 }}
                userInterfaceStyle={isDarkMode ? 'dark' : 'light'}
                rotateEnabled={false}
                pitchEnabled={false}
                toolbarEnabled={false}
                onMapReady={() => {
                    ready.current = true;
                    latestFit.current();
                }}
                // Al cambiar de tamaño (grande o pequeño) se vuelve a ver la ruta entera.
                onLayout={(event) => {
                    setLow(event.nativeEvent.layout.height < 200);
                    latestFit.current();
                }}
            >
                {legs.map((leg, n) =>
                    leg.segments.map((s, i) => (
                        <Polyline key={`${n}:${i}`} coordinates={s.points} strokeColor={s.color} strokeWidth={leg.width} lineCap='round' lineJoin='round' zIndex={n + 1} />
                    ))
                )}
                {driver && (
                    <Marker coordinate={driver} anchor={{ x: 0.5, y: 0.5 }} title={translate('Smayta.offer.you')}>
                        <Pin icon={faCar} />
                    </Marker>
                )}
                {pickup && (
                    <Marker coordinate={pickup} anchor={{ x: 0.5, y: 0.5 }} title={translate('Smayta.offer.pickup')}>
                        <Pin icon={faBoxOpen} />
                    </Marker>
                )}
                {dropoff && (
                    <Marker coordinate={dropoff} anchor={{ x: 0.5, y: 0.5 }} title={translate('Smayta.offer.dropoff')}>
                        <Pin icon={faHouseFlag} />
                    </Marker>
                )}
            </MapView>
            <YStack position='absolute' top={12} right={12} space='$2'>
                <MapButton
                    icon={expanded ? faCompress : faExpand}
                    label={translate(expanded ? 'Smayta.offer.mapShrink' : 'Smayta.offer.mapExpand')}
                    onPress={onToggle}
                    testID='offer-map-toggle'
                />
                {expanded && <MapButton icon={faArrowsToDot} label={translate('Smayta.offer.mapFit')} onPress={fit} testID='offer-map-fit' />}
            </YStack>
            {legend && (
                // Arriba: abajo va el logotipo de Google, que no se puede tapar.
                <XStack
                    position='absolute'
                    top={low ? 6 : 12}
                    left={12}
                    bg={theme.background?.val}
                    borderRadius='$4'
                    px='$3'
                    py='$2'
                    space='$3'
                    pointerEvents='none'
                    testID='offer-map-legend'
                >
                    {route.traffic ? (
                        LEGEND.map(({ speed, label }) => (
                            <XStack key={speed} alignItems='center' space='$1.5'>
                                <YStack width={14} height={5} borderRadius={3} bg={TRAFFIC_COLORS[speed]} />
                                <Text color={theme.textPrimary?.val} fontSize={12} maxFontSizeMultiplier={1.2}>
                                    {translate(label)}
                                </Text>
                            </XStack>
                        ))
                    ) : (
                        <Text color={theme.textPrimary?.val} fontSize={12} maxFontSizeMultiplier={1.2}>
                            {translate('Smayta.offer.noTraffic')}
                        </Text>
                    )}
                </XStack>
            )}
        </YStack>
    );
};

export default OfferMap;
