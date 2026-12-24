import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { ScrollView, RefreshControl, SafeAreaView, StyleSheet, Alert, Platform } from 'react-native';
import { Separator, Button, Image, Stack, Text, YStack, XStack, useTheme } from 'tamagui';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faFlagCheckered, faCheck, faBan } from '@fortawesome/free-solid-svg-icons';
import { BlurView } from '@react-native-community/blur';
import { PortalHost } from '@gorhom/portal';
import FastImage from 'react-native-fast-image';
import { Order, Place } from '@fleetbase/sdk';
import { formatDateTime } from '../utils/smayta-date';
import { titleize } from 'inflected';
import { formatCurrency, formatMeters, formatDuration, smartHumanize } from '../utils/format';
import { restoreFleetbasePlace } from '../utils/location';
import { toast } from '../utils/toast';
import { useAuth } from '../contexts/AuthContext';
import { useLocation } from '../contexts/LocationContext';
import { useLanguage } from '../contexts/LanguageContext';
import { activityLabel } from '../utils/smayta-status';
import { useOrderManager } from '../contexts/OrderManagerContext';
import { useTempStore } from '../contexts/TempStoreContext';
import useSocketClusterClient from '../hooks/use-socket-cluster-client';
import useStorage from '../hooks/use-storage';
import useAppTheme from '../hooks/use-app-theme';
import useOrderResource from '../hooks/use-order-resource';
import usePromiseWithLoading from '../hooks/use-promise-with-loading';
import useFleetbase from '../hooks/use-fleetbase';
import LiveOrderRoute from '../components/LiveOrderRoute';
import PlaceCard from '../components/PlaceCard';
import OrderItems from '../components/OrderItems';
import OrderTotal from '../components/OrderTotal';
import OrderWaypointList from '../components/OrderWaypointList';
import OrderPayloadEntities from '../components/OrderPayloadEntities';
import OrderDocumentFiles from '../components/OrderDocumentFiles';
import OrderCustomerCard from '../components/OrderCustomerCard';
import OrderProgressBar from '../components/OrderProgressBar';
import OrderCommentThread from '../components/OrderCommentThread';
import OrderProofOfDelivery from '../components/OrderProofOfDelivery';
import CurrentDestinationSelect from '../components/CurrentDestinationSelect';
import OrderActivitySelect from '../components/OrderActivitySelect';
import LoadingOverlay from '../components/LoadingOverlay';
import DestinationChangedAlert from '../components/DestinationChangedAlert';
import Badge from '../components/Badge';
import Spacer from '../components/Spacer';
import BackButton from '../components/BackButton';
import SafeSpinner from '../components/SafeSpinner';
import { Card, BigButton } from '../components/SmaytaUi';
import { SectionHeader, SectionInfoLine, ActionContainer } from '../components/Content';
import SmaytaStopCard from '../components/SmaytaStopCard';
import { getSmaytaToken, smayta } from '../utils/smayta-api';
import { startBusy } from '../utils/smayta-busy';
import { endOfTrip, farFrom, headingToDropoff, tripStops } from '../utils/smayta-trip';
import { tripBlockReason } from '../utils/smayta-accept';
import { cashToCollect, dropoffBeforeComplete, formatMoney, stopKind, stopPhone, callPhone, navigateTo, scannedProof, consumeScan } from '../utils/smayta-order';

import { translate } from '../utils/localize';
const getOrderDestination = (order, adapter) => {
    const pickup = order.getAttribute('payload.pickup');
    const waypoints = order.getAttribute('payload.waypoints', []) ?? [];
    const dropoff = order.getAttribute('payload.dropoff');
    const currentWaypoint = order.getAttribute('payload.current_waypoint');
    const locations = [pickup, ...waypoints, dropoff].filter(Boolean);
    const destination = locations.find((place) => place?.id === currentWaypoint) ?? locations[0];

    return new Place(destination, adapter);
};

/** Una posición nueva en 4 segundos como mucho; si no, vale la última. */
const freshLocation = async (trackLocation, last) => {
    let timer;
    const waited = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 4000);
    });
    const fresh = await Promise.race([Promise.resolve(trackLocation?.()).catch(() => null), waited]);
    clearTimeout(timer);
    return fresh ?? last;
};

const isOldAndroid = Platform.OS === 'android' && Platform.Version <= 31;
const OrderDetails = ({ route }) => {
    const params = route.params || {};
    const theme = useTheme();
    const navigation = useNavigation();
    const { t } = useLanguage();
    const { adapter } = useFleetbase();
    const { isDarkMode } = useAppTheme();
    const { driver } = useAuth();
    const { location, trackLocation } = useLocation();
    const { listen } = useSocketClusterClient();
    const { runWithLoading, isLoading } = usePromiseWithLoading();
    const { updateStorageOrder, setDimissedOrders } = useOrderManager();
    const { store, removeValue } = useTempStore();
    const [order, setOrder] = useState(new Order(params.order, adapter));
    const [activityLoading, setActivityLoading] = useState();
    const [distanceMatrix, setDistanceMatrix] = useState();
    const [nextActivity, setNextActivity] = useState([]);
    const [loadingOverlayMessage, setLoadingOverlayMessage] = useState();
    const [currentDestination, setCurrentDestination] = useState();
    const [isAccepting, setIsAccepting] = useState(false);
    const memoizedOrder = useMemo(() => order, [order?.id]);
    const { trackerData } = useOrderResource(memoizedOrder, { loadEta: false });
    const distanceLoadedRef = useRef(false);
    const isUpdatingActivity = useRef(false);
    // Smayta: cerrando el viaje (GPS, avisos y envío): un segundo toque no abre otro aviso ni lo cierra dos veces.
    // Mientras dura, el conductor está ocupado y una oferta nueva no le tapa la pantalla. Guarda cómo dejar de estarlo.
    const closing = useRef<(() => void) | null>(null);
    useEffect(() => () => closing.current?.(), []);
    const listenerRef = useRef();
    const activitySheetRef = useRef();
    const isAdhoc = order.getAttribute('adhoc') === true;
    const isIncomingAdhoc = isAdhoc && order.getAttribute('driver_assigned') === null;
    const isDriverAssigned = order.getAttribute('driver_assigned') !== null;
    const isOrderPing = isDriverAssigned === false && isAdhoc === true && !['completed', 'canceled'].includes(order.getAttribute('status'));
    const isNotStarted = order.isNotStarted && !order.isCanceled && !isOrderPing && order.getAttribute('status') !== 'completed';
    const isNavigatable = (order.isDispatched || order.isInProgress) && !['completed', 'canceled'].includes(order.getAttribute('status')) && !isIncomingAdhoc;
    const isMultipleWaypointOrder = (order.getAttribute('payload.waypoints', []) ?? []).length > 0;
    const isClosed = ['completed', 'canceled'].includes(order.getAttribute('status'));
    const customFieldKeys = order.getAttribute('custom_fields', []) ?? [];
    const showLoadingOverlay = isLoading('activityUpdate');
    // Alert destination changed state
    const [showDestAlert, setShowDestAlert] = useState(false);
    const [prevDest, setPrevDest] = useState<any>(null);
    const [currDest, setCurrDest] = useState<any>(null);

    const destination = useMemo(() => {
        const pickup = order.getAttribute('payload.pickup');
        const waypoints = order.getAttribute('payload.waypoints', []) ?? [];
        const dropoff = order.getAttribute('payload.dropoff');
        const currentWaypoint = order.getAttribute('payload.current_waypoint');
        const locations = [pickup, ...waypoints, dropoff].filter(Boolean);
        const destination = locations.find((place) => place?.id === currentWaypoint) ?? locations[0];

        return new Place(destination, adapter);
    }, [order, adapter]);

    const entitiesByDestination = useMemo(() => {
        const waypoints = order.getAttribute('payload.waypoints', []) ?? [];
        const entities = order.getAttribute('payload.entities', []) ?? [];

        // Return an empty array if there are no waypoints.
        if (!waypoints || waypoints.length === 0) {
            return [];
        }

        // Build the groups based on destination id.
        return waypoints.reduce((groups, waypoint) => {
            const destination = waypoint?.id;
            if (destination) {
                const destinationEntities = entities.filter((entity) => entity.destination === destination);
                if (destinationEntities.length > 0) {
                    groups.push({
                        destination,
                        waypoint,
                        entities: destinationEntities,
                    });
                }
            }
            return groups;
        }, []);
    }, [order]);

    const waypointsInProgress = useMemo(() => {
        const waypoints = order.getAttribute('payload.waypoints', []) ?? [];
        const statusesToSkip = ['completed', 'canceled'];

        if (waypoints.length === 0) {
            const pickup = restoreFleetbasePlace(order.getAttribute('payload.pickup'), adapter);
            const dropoff = restoreFleetbasePlace(order.getAttribute('payload.dropoff'), adapter);

            return [pickup, dropoff];
        }

        return waypoints
            .filter((waypoint) => {
                // Ensure waypoint.tracking exists and isn't one of the skipped statuses.
                return waypoint?.tracking && !statusesToSkip.includes(waypoint.tracking.toLowerCase());
            })
            .map((waypoint) => restoreFleetbasePlace(waypoint, adapter));
    }, [order, adapter]);

    // Smayta: la parada actual, qué hay que cobrar y si ya se escaneó el código.
    const currentStopKind = useMemo(() => stopKind(order, destination), [order, destination]);
    const currentStopPhone = useMemo(() => stopPhone(order, destination, currentStopKind), [order, destination, currentStopKind]);
    const cash = useMemo(() => cashToCollect(order), [order]);
    const [scanTick, setScanTick] = useState(0);
    const currentScan = useMemo(() => scannedProof(order.id, destination?.id), [order.id, destination?.id, scanTick]);
    useFocusEffect(
        useCallback(() => {
            setScanTick((n) => n + 1);
        }, [])
    );

    // Smayta: ¿se puede cancelar? Lo dice el servidor (no con la carga ya recogida). Sin la cuenta de Smayta no se sabe.
    const status = order.getAttribute('status');
    const [canCancel, setCanCancel] = useState(false);
    useFocusEffect(
        useCallback(() => {
            let alive = true;
            if (isIncomingAdhoc || ['completed', 'canceled'].includes(status)) {
                setCanCancel(false);
                return;
            }
            smayta
                .miViaje(order.id)
                .then((trip) => alive && setCanCancel(trip?.can_cancel === true))
                .catch(() => {});
            return () => {
                alive = false;
            };
        }, [order.id, status, isIncomingAdhoc])
    );

    const startNavigation = useCallback(() => navigateTo(destination), [destination]);
    const changeNavigationApp = useCallback(() => navigateTo(destination, { ask: true }), [destination]);
    const scanCurrentStop = useCallback(() => {
        navigation.navigate('ProofOfDelivery', {
            activity: { pod_method: 'scan' },
            scanOnly: true,
            order: order.serialize(),
            waypoint: destination?.serialize ? destination.serialize() : destination,
        });
    }, [order, destination, navigation]);

    const alertDestinationChanged = (previousDestination, currentDestination, order) => {
        return Alert.alert(
            translate('OrderScreen.waypointCompleted'),
            translate('Smayta.destinationChanged', { previous: previousDestination.getAttribute('address'), current: currentDestination.getAttribute('address') }),
            [
                {
                    text: translate('OrderScreen.continue'),
                    isPreferred: true,
                    onPress: () => {
                        return startOrder({ skipDispatch: true });
                    },
                },
            ]
        );
    };

    const updateOrder = useCallback(
        (order) => {
            setOrder(order);
            updateStorageOrder(order.serialize(), ['current', 'active', 'recent']);
        },
        [setOrder, updateStorageOrder]
    );

    const getDistanceMatrix = useCallback(async () => {
        if (distanceLoadedRef.current) return;
        try {
            const distanceMatrixData = await order.getDistanceAndTime();
            setDistanceMatrix(distanceMatrixData);
            distanceLoadedRef.current = true;
        } catch (err) {
            console.warn('Error loading order distance matrix:', err);
        }
    }, [order]);

    const reloadOrder = useCallback(async () => {
        try {
            const reloadedOrder = await runWithLoading(order.reload(), 'isReloading');
            updateOrder(reloadedOrder);
            distanceLoadedRef.current = false;
        } catch (err) {
            console.warn('Error reloading order:', err);
        }
    }, [order]);

    const setOrderDestination = useCallback(
        async (waypoint) => {
            if (!waypoint) {
                return;
            }

            try {
                const updatedOrder = await runWithLoading(order.setDestination(waypoint.id), 'setOrderDestination');
                updateOrder(updatedOrder);
                return updatedOrder;
            } catch (err) {
                console.warn('Error changing order destination:', err);
            }
        },
        [order]
    );

    const startOrder = useCallback(
        async (params = {}) => {
            isUpdatingActivity.current = true;

            try {
                const updatedOrder = await runWithLoading(order.start(params), 'startOrder');
                updateOrder(updatedOrder);
            } catch (err) {
                console.warn('Error starting order:', err, err.message);
                const errorMessage = err.message ?? '';
                if (errorMessage.startsWith('Order has not been dispatched')) {
                    return Alert.alert(translate('OrderScreen.orderNotDispatchedYet'), translate('Smayta.notDispatchedContinue'), [
                        {
                            text: translate('OrderScreen.yes'),
                            onPress: () => {
                                return startOrder({ skipDispatch: true });
                            },
                        },
                        {
                            text: translate('OrderScreen.cancel'),
                            onPress: () => {
                                return reloadOrder();
                            },
                        },
                    ]);
                }
            } finally {
                isUpdatingActivity.current = false;
            }
        },
        [order, adapter]
    );

    const updateOrderActivity = useCallback(async () => {
        if (closing.current) return;
        activitySheetRef.current?.openBottomSheet();

        try {
            const activity = await runWithLoading(order.getNextActivity({ waypoint: destination?.id }), 'nextOrderActivity');
            if (activity.code === 'dispatched') {
                return Alert.alert(translate('OrderScreen.warning'), translate('Smayta.notDispatchedContinue'), [
                    {
                        text: translate('OrderScreen.yes'),
                        onPress: async () => {
                            try {
                                const updatedOrder = await order.updateActivity({ skipDispatch: true });
                                updateOrder(updatedOrder);
                            } catch (err) {
                                console.warn('Error updating order activity:', err);
                            }
                        },
                    },
                    {
                        text: translate('OrderScreen.cancel'),
                        onPress: () => {
                            return reloadOrder();
                        },
                    },
                ]);
            }

            // Smayta: en la recogida no se termina el viaje, se pasa a la entrega.
            const dropoff = dropoffBeforeComplete(order, destination, activity);
            if (dropoff) {
                const updatedOrder = await setOrderDestination(dropoff);
                if (updatedOrder && getOrderDestination(updatedOrder, adapter)?.id === dropoff.id) {
                    activitySheetRef.current?.closeBottomSheet();
                    return toast.success(translate('Smayta.pickupDone'));
                }
                // Si Fleetbase no lo cambia, se enseña su paso: el conductor no se queda bloqueado.
                toast.error(translate('Smayta.toDropoffFailed'));
            }

            setNextActivity(activity);
        } catch (err) {
            console.warn('Error fetching next activity for order:', err);
        }
    }, [order]);

    const sendOrderActivityUpdate = useCallback(
        async (activity, proof, options: { cashConfirmed?: boolean; farConfirmed?: boolean } = {}) => {
            if (activity.complete) {
                // Con la prueba o ya confirmado es el mismo cierre, que sigue.
                if (closing.current && !proof && !options.farConfirmed && !options.cashConfirmed) return;
                closing.current = closing.current ?? startBusy('closing');
            }
            const stopClosing = () => {
                closing.current?.();
                closing.current = null;
            };
            // Al pasar a la prueba o al resumen sigue ocupado hasta que esa pantalla, que también lo marca, está delante.
            const handOver = () => {
                const release = closing.current;
                closing.current = null;
                if (release) setTimeout(release, 1000);
            };

            // Smayta: si está lejos del destino, preguntar antes de cerrar (casi siempre es un toque sin querer).
            if (activity.complete && !options.farConfirmed && !proof) {
                setActivityLoading(activity.code);
                const meters = farFrom(await freshLocation(trackLocation, location), endOfTrip(order, destination));
                setActivityLoading(null);
                if (meters !== null) {
                    return Alert.alert(translate('Smayta.farTitle'), translate('Smayta.farText', { distance: formatMeters(meters) }), [
                        {
                            text: translate('Smayta.farNotYet'),
                            style: 'cancel',
                            onPress: stopClosing,
                        },
                        {
                            text: translate('Smayta.farFinish'),
                            onPress: () => {
                                sendOrderActivityUpdate(activity, proof, { ...options, farConfirmed: true });
                            },
                        },
                    ]);
                }
                options = { ...options, farConfirmed: true };
            }

            // Smayta: antes de terminar la entrega, confirmar que se ha cobrado el efectivo.
            if (activity.complete && cash && !options.cashConfirmed && !proof) {
                return Alert.alert(translate('Smayta.cashConfirmTitle'), translate('Smayta.cashConfirmText', { amount: formatMoney(cash.amount, cash.currency) }), [
                    {
                        text: translate('Smayta.cashNotYet'),
                        style: 'cancel',
                        onPress: stopClosing,
                    },
                    {
                        text: translate('Smayta.cashCollected'),
                        onPress: () => {
                            sendOrderActivityUpdate(activity, proof, { ...options, cashConfirmed: true });
                        },
                    },
                ]);
            }

            setActivityLoading(activity.code);

            // Si ya escaneó el código en esta parada, esa es la prueba.
            const scanProof = !proof && activity.require_pod ? scannedProof(order.id, destination?.id) : null;
            if (scanProof) {
                proof = { id: scanProof };
            }

            if (activity.require_pod && !proof) {
                activitySheetRef.current?.closeBottomSheet();
                setActivityLoading(null);
                handOver();
                return navigation.navigate('ProofOfDelivery', { activity, order: order.serialize(), waypoint: destination.serialize() });
            }

            // Track current destination
            const previousDestination = getOrderDestination(order, adapter);

            isUpdatingActivity.current = true;
            setLoadingOverlayMessage(translate('Smayta.updatingStatus', { status: activityLabel(activity).title }));

            try {
                const updatedOrder = await runWithLoading(order.updateActivity({ activity, proof: proof?.id }), 'activityUpdate');
                updateOrder(updatedOrder);
                setNextActivity([]);
                setLoadingOverlayMessage(null);
                toast.success(translate('Smayta.statusUpdated', { status: activityLabel(activity).title }));
                if (scanProof) consumeScan(order.id, destination?.id);

                if (updatedOrder.getAttribute('status') === 'completed') {
                    handOver();
                    navigation.navigate('SmaytaTripEnd', { orderId: order.id, ...tripStops(order) });
                    return;
                }

                const currentDestination = getOrderDestination(updatedOrder, adapter);
                const shouldNotifyUserDestinationChanged = activity.complete && updatedOrder.status !== 'completed' && previousDestination?.id !== currentDestination?.id;
                if (shouldNotifyUserDestinationChanged) {
                    setPrevDest(previousDestination);
                    setCurrDest(currentDestination);
                    setShowDestAlert(true);
                }
            } catch (err) {
                console.warn('Error updating order activity:', err);
            } finally {
                stopClosing();
                isUpdatingActivity.current = false;
                setActivityLoading(null);
                setLoadingOverlayMessage(null);
                activitySheetRef.current?.closeBottomSheet();
            }
        },
        [order, destination, cash, navigation, location, trackLocation]
    );

    const completeOrder = useCallback(
        async (activity) => {
            setActivityLoading(activity.code);
            isUpdatingActivity.current = true;

            try {
                const updatedOrder = await runWithLoading(order.complete(), 'completeOrder');
                updateOrder(updatedOrder);
                setNextActivity([]);
            } catch (err) {
                console.warn('Error updating order activity:', err);
            } finally {
                isUpdatingActivity.current = false;
                setActivityLoading(null);
            }
        },
        [order]
    );

    const handleAdhocAccept = useCallback(async () => {
        Alert.alert(translate('OrderScreen.acceptAdHocOrder'), translate('Smayta.acceptAdhocText'), [
            {
                text: translate('OrderScreen.cancel'),
                style: 'cancel',
            },
            {
                text: translate('OrderScreen.accept'),
                onPress: async () => {
                    setIsAccepting(true);

                    try {
                        const reason = await tripBlockReason();
                        if (reason) return toast.error(reason);
                        const startedOrder = await order.start({ assign: driver.id });
                        setOrder(startedOrder);
                    } catch (err) {
                        console.warn('Error assigning driver to ad-hoc order:', err);
                    } finally {
                        setIsAccepting(false);
                    }
                },
            },
        ]);
    }, [order, driver, setIsAccepting]);

    const handleAdhocDismissal = useCallback(() => {
        Alert.alert(translate('OrderScreen.dismissAdHocOrder'), translate('Smayta.dismissAdhocText'), [
            {
                text: translate('OrderScreen.cancel'),
                style: 'cancel',
            },
            {
                text: translate('OrderScreen.ok'),
                onPress: () => {
                    setDimissedOrders((prevDismissedOrders) => [...prevDismissedOrders, order.id]);
                    navigation.goBack();
                },
            },
        ]);
    }, [order, setDimissedOrders]);

    useEffect(() => {
        if (!order) return;
        // If order has no adapter set - this is not good
        if (!order.adapter) {
            setOrder(order.setAdapter(adapter));
        }
    }, [adapter]);

    useEffect(() => {
        if (order && !distanceLoadedRef.current) {
            getDistanceMatrix();
        }
    }, [order, getDistanceMatrix]);

    useEffect(() => {
        if (listenerRef.current) {
            return;
        }

        // Mientras el viaje no es suyo, el canal puede tardar en abrirse: si ya ha salido de la pantalla, se cierra.
        let mounted = true;
        const listenForUpdates = async () => {
            const listener = await listen(`order.${order.id}`, (event) => {
                // only reload order if status changed
                // need to prevent duplicate reload if order is reloaded from updating activity
                if (isUpdatingActivity && isUpdatingActivity.current === true) {
                    return;
                }
                if (order.getAttribute('status') !== event.data.status) {
                    reloadOrder();
                }
            });
            if (listener && !mounted) {
                listener.stop();
            } else if (listener) {
                listenerRef.current = listener;
            }
        };

        listenForUpdates();

        return () => {
            mounted = false;
            if (listenerRef.current) {
                listenerRef.current.stop();
            }
        };
    }, [listen, order.id]);

    useEffect(() => {
        const updateActivityWithProof = async (activity, proof) => {
            try {
                await sendOrderActivityUpdate(activity, proof);
            } catch (err) {
                console.warn('Error attempting to update activity with proof:', err);
            } finally {
                removeValue('proof');
            }
        };

        if (store.proof) {
            // Storage has new proof
            console.log('Temp store is containing recent proof!', store.proof);
            const { activity, proof } = store.proof;
            updateActivityWithProof(activity, proof);
        }
    }, [store.proof]);

    return (
        <YStack flex={1} bg='$background'>
            <DestinationChangedAlert
                visible={showDestAlert}
                previousDestination={prevDest}
                currentDestination={currDest}
                onClose={() => {
                    setShowDestAlert(false);
                }}
            />
            <ScrollView
                showsVerticalScrollIndicator={false}
                showsHorizontalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={isLoading('isReloading')} onRefresh={reloadOrder} tintColor={theme['$blue-500'].val} />}
            >
                <YStack position='relative' width='100%' height={350} borderBottomWidth={0} borderColor='$borderColorWithShadow'>
                    <YStack position='absolute' top={0} left={0} right={0} zIndex={1}>
                        <XStack bg='$info' borderBottomWidth={1} borderColor='$infoBorder' padding='$3' space='$2'>
                            <YStack>
                                <Image
                                    width={60}
                                    height={60}
                                    bg='white'
                                    padding='$1'
                                    borderRadius='$1'
                                    source={{ uri: `data:image/png;base64,${order.getAttribute('tracking_number.qr_code')}` }}
                                />
                            </YStack>
                            <XStack flex={1} justifyContent='space-between'>
                                <YStack flex={1}>
                                    <Text color={isDarkMode ? '$textPrimary' : '$gray-100'} fontSize={19} fontWeight='bold'>
                                        {order.getAttribute('tracking_number.tracking_number')}
                                    </Text>
                                    <Text color={isDarkMode ? '$textPrimary' : '$gray-200'} fontSize={15}>
                                        {formatDateTime(new Date(order.getAttribute('created_at')))}
                                    </Text>
                                </YStack>
                                <YStack>
                                    <Badge status={order.getAttribute('status')} />
                                </YStack>
                            </XStack>
                        </XStack>
                    </YStack>
                    <LiveOrderRoute
                        order={order}
                        zoom={4}
                        edgePaddingTop={80}
                        edgePaddingBottom={30}
                        edgePaddingLeft={30}
                        edgePaddingRight={30}
                        focusCurrentDestination={isMultipleWaypointOrder}
                        currentDestination={destination}
                    />
                </YStack>
                <ActionContainer space='$3'>
                    {isOldAndroid && showLoadingOverlay && (
                        <YStack>
                            <XStack alignItems='center' gap='$2' borderWidth={1} borderColor='$infoBorder' bg='$info' py='$2' px='$3' borderRadius='$5'>
                                <SafeSpinner color={theme.infoText.val} />
                                <Text color='$infoText' fontSize='$4'>
                                    {loadingOverlayMessage}
                                </Text>
                            </XStack>
                        </YStack>
                    )}
                    <XStack space='$2' ml={-5}>
                        {isIncomingAdhoc && (
                            <XStack flex={1} space='$2' ml={5}>
                                <Button onPress={handleAdhocAccept} flex={1} height={60} bg='$success' borderWidth={1} borderColor='$successBorder' disabled={isAccepting}>
                                    <Button.Icon>
                                        {isAccepting ? <SafeSpinner color={theme.successText.val} /> : <FontAwesomeIcon icon={faCheck} color={theme.successText.val} />}
                                    </Button.Icon>
                                    <Button.Text color='$successText'>{translate('OrderScreen.acceptOrder')}</Button.Text>
                                </Button>
                                <Button onPress={handleAdhocDismissal} flex={1} height={60} bg='$error' borderWidth={1} borderColor='$errorBorder' disabled={isAccepting}>
                                    <Button.Icon>
                                        <FontAwesomeIcon icon={faBan} color={theme.errorText.val} />
                                    </Button.Icon>
                                    <Button.Text color='$errorText'>{translate('OrderScreen.dismissOrder')}</Button.Text>
                                </Button>
                            </XStack>
                        )}
                    </XStack>
                    {!isIncomingAdhoc && destination && (isNavigatable || isNotStarted) && (
                        <SmaytaStopCard
                            destination={destination}
                            kind={currentStopKind}
                            phone={currentStopPhone}
                            cash={cash}
                            scanned={!!currentScan}
                            onNavigate={startNavigation}
                            onChangeNavigationApp={changeNavigationApp}
                            onCall={() => callPhone(currentStopPhone)}
                            onScan={scanCurrentStop}
                        />
                    )}
                    {!isIncomingAdhoc && !isClosed && (
                        <YStack>
                            <CurrentDestinationSelect
                                destination={destination}
                                waypoints={waypointsInProgress}
                                onChange={setOrderDestination}
                                isLoading={isLoading('setOrderDestination')}
                                snapTo='80%'
                            />
                        </YStack>
                    )}
                </ActionContainer>
                {status === 'canceled' && !!getSmaytaToken() && (
                    <YStack px='$4' pb='$4'>
                        <Card tone='warning'>
                            <Text color='$warningText' fontSize='$5'>
                                {translate('Smayta.cancel.orderCancelled')}
                            </Text>
                            <BigButton tone='info' title={translate('Smayta.cancel.tell')} onPress={() => navigation.navigate('SmaytaCancellations')} />
                        </Card>
                    </YStack>
                )}
                <SectionHeader title={translate('OrderScreen.orderInformation')} />
                <YStack py='$4'>
                    <SectionInfoLine title={translate('OrderScreen.id')} value={order.id} />
                    <Separator />
                    <SectionInfoLine title={translate('OrderScreen.internalId')} value={order.getAttribute('internal_id')} />
                    <Separator />
                    <SectionInfoLine title={translate('OrderScreen.trackingNumber')} value={order.getAttribute('tracking_number.tracking_number')} />
                    <Separator />
                    <SectionInfoLine
                        title={translate('OrderScreen.proofOfDelivery')}
                        value={
                            order.getAttribute('pod_required')
                                ? translate(`Smayta.pod.${order.getAttribute('pod_method')}`, { defaultValue: titleize(order.getAttribute('pod_method')) })
                                : '-'
                        }
                    />
                    <Separator />
                    <SectionInfoLine title={translate('OrderScreen.type')} value={titleize(order.getAttribute('type'))} />
                    <Separator />
                    <SectionInfoLine title={translate('OrderScreen.dateCreated')} value={formatDateTime(new Date(order.getAttribute('created_at')))} />
                    <Separator />
                    <SectionInfoLine
                        title={translate('OrderScreen.dateScheduled')}
                        value={order.getAttribute('scheduled_at') ? formatDateTime(new Date(order.getAttribute('scheduled_at'))) : '-'}
                    />
                    <Separator />
                    <SectionInfoLine
                        title={translate('Smayta.tripCard.published')}
                        value={order.getAttribute('dispatched_at') ? formatDateTime(new Date(order.getAttribute('dispatched_at'))) : '-'}
                    />
                    {customFieldKeys.map((key, index) => (
                        <YStack key={index}>
                            <Separator />
                            <SectionInfoLine title={smartHumanize(key)} value={order.getAttribute(key)} />
                        </YStack>
                    ))}
                </YStack>
                <SectionHeader title={translate('OrderScreen.orderRoute')} />
                <YStack px='$3' py='$4'>
                    <OrderWaypointList order={order} />
                </YStack>
                <SectionHeader title={translate('OrderScreen.orderProgress')} />
                <YStack>
                    <YStack px='$3' py='$4'>
                        <OrderProgressBar
                            order={order}
                            progress={trackerData.progress_percentage}
                            firstWaypointCompleted={trackerData.first_waypoint_completed}
                            lastWaypointCompleted={trackerData.last_waypoint_completed}
                        />
                    </YStack>
                    <YStack pb='$3'>
                        <SectionInfoLine title={translate('OrderScreen.currentDestination')} value={trackerData.current_destination?.address} />
                        <Separator />
                        <SectionInfoLine title={translate('OrderScreen.nextDestination')} value={trackerData.next_destination?.address} />
                        <Separator />
                        <SectionInfoLine title={translate('OrderScreen.totalDistance')} value={formatMeters(trackerData.total_distance)} />
                        <Separator />
                        <SectionInfoLine title={translate('OrderScreen.startTime')} value={trackerData.start_time ? '-' : trackerData.start_time} />
                        <Separator />
                        <SectionInfoLine
                            title={translate('OrderScreen.currentEta')}
                            value={trackerData.current_destination_eta === -1 ? 'N/A' : formatDuration(trackerData.current_destination_eta)}
                        />
                        <Separator />
                        <SectionInfoLine title={translate('OrderScreen.ect')} value={trackerData.estimated_completion_time_formatted} />
                    </YStack>
                </YStack>
                <SectionHeader title={translate('OrderScreen.orderNotes')} />
                <YStack px='$3' py='$4'>
                    <Text color='$textPrimary'>{order.getAttribute('notes', 'N/A') ?? 'N/A'}</Text>
                </YStack>
                <SectionHeader title={translate('OrderScreen.orderProof')} />
                <YStack>
                    <OrderProofOfDelivery order={order} />
                </YStack>
                <SectionHeader title={translate('OrderScreen.orderPayload')} />
                <YStack>
                    <OrderPayloadEntities order={order} onPress={({ entity, waypoint }) => navigation.navigate('Entity', { entity, waypoint })} />
                </YStack>
                {order.isAttributeFilled('customer') && (
                    <>
                        <SectionHeader title={translate('OrderScreen.customer')} />
                        <YStack px='$3' py='$4'>
                            <OrderCustomerCard customer={order.getAttribute('customer')} />
                        </YStack>
                    </>
                )}
                <SectionHeader title={translate('OrderScreen.orderDocumentsFiles')} />
                <YStack>
                    <OrderDocumentFiles order={order} />
                </YStack>
                <SectionHeader title={translate('OrderScreen.orderComments')} />
                <YStack px='$2' py='$4'>
                    <OrderCommentThread order={order} />
                </YStack>
                {canCancel && !headingToDropoff(order) && (
                    <YStack px='$4' pt='$4'>
                        <Button
                            height={48}
                            bg='transparent'
                            borderWidth={1}
                            borderColor='$errorBorder'
                            onPress={() => navigation.navigate('SmaytaTripCancel', { orderId: order.id })}
                            testID='trip-cancel'
                        >
                            <Button.Text color='$textPrimary' fontSize='$5'>
                                {translate('Smayta.cancel.open')}
                            </Button.Text>
                        </Button>
                    </YStack>
                )}
                <Spacer height={200} />
            </ScrollView>
            {!isIncomingAdhoc && (isNotStarted || order.isInProgress) && (
                <YStack position='absolute' left={0} right={0} bottom={0} px='$3' pt='$3' pb='$5' bg='$background' borderTopWidth={1} borderColor='$borderColor'>
                    {isNotStarted ? (
                        <Button height={60} onPress={() => startOrder()} bg='$success' borderWidth={1} borderColor='$successBorder' disabled={isLoading('startOrder')}>
                            <Button.Icon>
                                {isLoading('startOrder') ? <SafeSpinner color={theme.successText.val} /> : <FontAwesomeIcon icon={faFlagCheckered} color={theme.successText.val} size={20} />}
                            </Button.Icon>
                            <Button.Text color='$successText' fontSize='$6' fontWeight='bold'>
                                {translate('OrderScreen.startOrder')}
                            </Button.Text>
                        </Button>
                    ) : (
                        <Button height={60} onPress={() => updateOrderActivity()} bg='$success' borderWidth={1} borderColor='$successBorder' disabled={isLoading('nextOrderActivity')}>
                            <Button.Icon>
                                {isLoading('nextOrderActivity') ? <SafeSpinner color={theme.successText.val} /> : <FontAwesomeIcon icon={faCheck} color={theme.successText.val} size={20} />}
                            </Button.Icon>
                            <Button.Text color='$successText' fontSize='$6' fontWeight='bold'>
                                {translate(currentStopKind === 'pickup' ? 'Smayta.nextStepPickup' : currentStopKind === 'dropoff' ? 'Smayta.nextStepDropoff' : 'Smayta.nextStep')}
                            </Button.Text>
                        </Button>
                    )}
                </YStack>
            )}
            {isOldAndroid ? (
                <YStack />
            ) : (
                <LoadingOverlay
                    text={loadingOverlayMessage}
                    visible={showLoadingOverlay}
                    spinnerColor={isDarkMode ? '$textPrimary' : '$white'}
                    textColor={isDarkMode ? '$textPrimary' : '$white'}
                />
            )}
            <OrderActivitySelect
                ref={activitySheetRef}
                onChange={sendOrderActivityUpdate}
                waypoint={destination}
                activities={nextActivity}
                activityLoading={activityLoading}
                isLoading={isLoading('nextOrderActivity')}
                snapTo='80%'
                portalHost='OrderScreenPortal'
            />
            <PortalHost name='OrderScreenPortal' />
        </YStack>
    );
};

// Un viaje, una pantalla: al aceptar otro con uno abierto, la navegación solo cambia los parámetros de esta y, sin la
// clave, seguiría enseñando y cambiando el anterior.
const OrderScreen = (props) => <OrderDetails key={props.route.params?.order?.id} {...props} />;

export default OrderScreen;
