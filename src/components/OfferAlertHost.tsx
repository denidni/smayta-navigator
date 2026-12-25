import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Order } from '@fleetbase/sdk';
import { useAuth } from '../contexts/AuthContext';
import { useLocation } from '../contexts/LocationContext';
import { useNotification } from '../contexts/NotificationContext';
import { useOrderManager } from '../contexts/OrderManagerContext';
import useFleetbase from '../hooks/use-fleetbase';
import { translate } from '../utils/localize';
import { getDistance } from '../utils/location';
import { toast } from '../utils/toast';
import { smayta, type OfferEarnings } from '../utils/smayta-api';
import type { MapPoint, OfferRoute } from '../utils/offer-route';
import { cashToCollect } from '../utils/smayta-order';
import { exclusiveOffer, nextOpenOffer, pickOffer, remainingFraction, secondsLeft, tripPayment, type IncomingOffer } from '../utils/smayta-offer';
import { ensureOfferChannel, startRinging, stopRinging, updateRinging } from '../utils/offer-ringer';
import { speak, stopSpeaking } from '../utils/smayta-voice';
import { useHiddenAmounts } from '../utils/smayta-privacy';
import { smaytaErrorMessage } from './SmaytaUi';
import OfferAlert, { offerSpeech, type OfferDetails } from './OfferAlert';

/** Cada cuánto se pregunta por ofertas nuevas mientras está conectado (además de con cada aviso de un viaje). */
export const OFFER_POLL_MS = 15000;

/** La recogida o la entrega. Un viaje solo con paradas (`waypoints`) empieza en la primera y acaba en la última, como en `stopKind`. */
function placeOf(order: any, key: 'pickup' | 'dropoff'): any {
    const place = (k: string) => order?.getAttribute?.(`payload.${k}`) ?? null;
    if (place('pickup') || place('dropoff')) return place(key);
    const waypoints = place('waypoints');
    if (!Array.isArray(waypoints) || waypoints.length < 2) return null;
    return (key === 'pickup' ? waypoints[0] : waypoints[waypoints.length - 1]) ?? null;
}

function positionOf(location: any): MapPoint | null {
    const latitude = Number(location?.coords?.latitude ?? NaN);
    const longitude = Number(location?.coords?.longitude ?? NaN);
    return Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

function detailsOf(order: any, location: any): OfferDetails {
    const pickup = placeOf(order, 'pickup');
    const dropoff = placeOf(order, 'dropoff');
    let toPickup: number | null = null;
    try {
        if (pickup && location?.coords) toPickup = getDistance([location.coords.latitude, location.coords.longitude], pickup);
    } catch {
        toPickup = null;
    }
    const trip = Number(order?.getAttribute?.('distance'));
    return {
        pickup,
        dropoff,
        toPickup: Number.isFinite(toPickup) ? toPickup : null,
        tripDistance: Number.isFinite(trip) && trip > 0 ? trip : null,
        cash: cashToCollect(order),
        payment: tripPayment(order),
    };
}

/**
 * SmaytaGo: enseña la oferta de viaje a pantalla completa, con cuenta atrás,
 * sonido y vibración, esté donde esté el conductor dentro de la app (va en
 * `DriverLayout`). Solo con el conductor conectado.
 */
const OfferAlertHost = () => {
    const navigation = useNavigation<any>();
    const { driver, isOnline } = useAuth();
    const { location } = useLocation();
    const { fleetbase, adapter } = useFleetbase();
    const { nearbyOrders, reloadNearbyOrders, reloadCurrentOrders, reloadActiveOrders, dismissedOrders, setDimissedOrders } = useOrderManager();
    const { addNotificationListener, removeNotificationListener } = useNotification();

    const [now, setNow] = useState(Date.now());
    const [exclusive, setExclusive] = useState<IncomingOffer | null>(null);
    const [offer, setOffer] = useState<IncomingOffer | null>(null);
    const [loaded, setLoaded] = useState<{ key: string; order: any } | null>(null);
    /** El viaje de esta oferta: al cambiar de oferta, el de la anterior deja de valer en el acto. */
    const order = offer && loaded?.key === offer.key ? loaded.order : null;
    const [earned, setEarned] = useState<{ key: string; value: OfferEarnings | null } | null>(null);
    const [routed, setRouted] = useState<{ key: string; value: OfferRoute | null } | null>(null);
    const [placed, setPlaced] = useState<{ key: string; value: MapPoint } | null>(null);
    /** Igual que el viaje: lo de otra oferta no se enseña ni un instante. */
    const mine = <T,>(saved: { key: string; value: T } | null): T | undefined => (offer && saved?.key === offer.key ? saved.value : undefined);
    const earnings = mine(earned) ?? null;
    /** undefined: calculándose. */
    const route = mine(routed);
    /** Dónde estaba al llegar la oferta: la ruta sale de ahí y no se vuelve a pedir al moverse. */
    const origin = mine(placed) ?? null;
    const [accepting, setAccepting] = useState(false);
    const [declining, setDeclining] = useState(false);
    /** La oferta que el conductor ha silenciado: se calla, pero sigue a la vista y con su tiempo. */
    const [mutedKey, setMutedKey] = useState<string | null>(null);
    const muted = !!offer && mutedKey === offer.key;
    /** Silenciada o ya contestada, aunque el servidor aún no haya respondido: ni suena, ni vibra, ni se lee. */
    const quiet = muted || accepting || declining;
    const expired = useRef(false);
    const spoken = useRef<string | null>(null);
    const hideAmounts = useHiddenAmounts();
    /** Ofertas que ya sonaron o se contestaron: no vuelven a salir. */
    const handled = useRef<Set<string>>(new Set());
    /** La última ruta pedida: oferta y si se sabía dónde está el conductor. */
    const routeAsked = useRef<string | null>(null);
    /** Número de la última petición de ruta: una respuesta de otra anterior ya no vale, aunque sea de la misma oferta. */
    const routeRequest = useRef(0);

    const openOrders = useMemo(() => (Array.isArray(nearbyOrders) ? nearbyOrders : []), [nearbyOrders]);

    const checkExclusive = useCallback(async () => {
        try {
            const server = await smayta.miOferta();
            const next = exclusiveOffer(server, Date.now());
            setExclusive(next && !handled.current.has(next.key) ? next : null);
        } catch {
            // Sin red o servidor antiguo: ya avisará el siguiente intento.
        }
    }, []);

    const checkAll = useCallback(() => {
        checkExclusive();
        reloadNearbyOrders?.({}, { setLoadingFlag: false });
    }, [checkExclusive, reloadNearbyOrders]);

    // Preguntar mientras está conectado y la app está delante.
    useEffect(() => {
        if (!isOnline || !driver) {
            setExclusive(null);
            return;
        }
        ensureOfferChannel(translate('Smayta.offer.channelName'), translate('Smayta.offer.channelDescription'), {
            noVibration: translate('Smayta.alerts.channelNoVibration'),
            silent: translate('Smayta.alerts.channelSilent'),
        });
        checkExclusive();
        const interval = setInterval(() => {
            if (AppState.currentState === 'active') checkAll();
        }, OFFER_POLL_MS);
        const sub = AppState.addEventListener('change', (state) => state === 'active' && checkAll());
        return () => {
            clearInterval(interval);
            sub.remove();
        };
    }, [isOnline, driver?.id, checkExclusive, checkAll]);

    // Un aviso de un viaje (asignado, ofrecido…): se mira enseguida.
    useEffect(() => {
        const onPush = (notification: any) => {
            const id = notification?.payload?.id;
            if (isOnline && typeof id === 'string' && id.startsWith('order_')) checkAll();
        };
        addNotificationListener(onPush);
        return () => removeNotificationListener(onPush);
    }, [addNotificationListener, removeNotificationListener, isOnline, checkAll]);

    // Qué oferta se enseña.
    useEffect(() => {
        const t = Date.now();
        const open = isOnline ? nextOpenOffer(openOrders, handled.current, dismissedOrders ?? [], t) : null;
        setOffer((current) => (isOnline ? pickOffer(current, exclusive, open, t) : null));
    }, [exclusive, openOrders, dismissedOrders, isOnline, now]);

    // Reloj de la cuenta atrás (solo con una oferta abierta).
    useEffect(() => {
        if (!offer) return;
        const tick = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(tick);
    }, [offer?.key]);

    // Datos del viaje: de la lista de cercanos o de Fleetbase.
    useEffect(() => {
        setLoaded(null);
        if (!offer) return;
        const { key } = offer;
        const listed = openOrders.find((o: any) => o?.id === offer.orderId);
        if (listed) {
            setLoaded({ key, order: listed });
            return;
        }
        let alive = true;
        fleetbase?.orders
            ?.findRecord(offer.orderId)
            .then((found: any) => alive && setLoaded({ key, order: typeof found?.getAttribute === 'function' ? found : new Order(found, adapter) }))
            .catch((error: unknown) => console.warn('[Oferta] No se pudo cargar el viaje:', error));
        return () => {
            alive = false;
        };
    }, [offer?.key]);

    // Lo que gana, una vez por oferta. Si falla, la oferta sale igual, sin ello.
    useEffect(() => {
        setEarned(null);
        if (!offer) return;
        const { key } = offer;
        let alive = true;
        smayta
            .gananciaOferta(offer.orderId)
            .then((e) => alive && setEarned({ key, value: e }))
            .catch((error: unknown) => console.warn('[Oferta] Sin ganancia:', error));
        return () => {
            alive = false;
        };
    }, [offer?.key]);

    // Otra oferta: ruta desde cero.
    useEffect(() => {
        setRouted(null);
        setPlaced(null);
        routeAsked.current = null;
        routeRequest.current += 1;
    }, [offer?.key]);

    // La ruta, una vez por oferta. Si al llegar aún no se sabía dónde está el
    // conductor (app recién abierta), otra vez al saberlo, sin quitar la que se ve.
    const located = positionOf(location) !== null;
    useEffect(() => {
        if (!offer) return;
        const position = positionOf(location);
        if (position) setPlaced((saved) => (saved?.key === offer.key ? saved : { key: offer.key, value: position }));
        // Si el GPS se pierde a mitad, vale la que ya se pidió.
        const wanted = `${offer.key}:${position ? 'located' : 'unknown'}`;
        if (routeAsked.current === wanted || routeAsked.current === `${offer.key}:located`) return;
        routeAsked.current = wanted;
        const request = ++routeRequest.current;
        const { key } = offer;
        // Si falla o no hay ruta nueva, se queda la que ya se veía de esta oferta.
        const show = (r: OfferRoute | null) => {
            if (routeRequest.current === request) setRouted((saved) => ({ key, value: r ?? (saved?.key === key ? saved.value : null) }));
        };
        smayta
            .rutaOferta(offer.orderId, position)
            .then(show)
            .catch((error: unknown) => {
                console.warn('[Oferta] Sin ruta:', error);
                show(null);
            });
    }, [offer?.key, located]);

    const seconds = offer ? secondsLeft(offer, now) : 0;

    // Sonar y vibrar mientras espera; parar al contestar o caducar.
    useEffect(() => {
        if (!offer || seconds <= 0 || quiet) {
            stopRinging();
            return;
        }
        const pickup = order ? placeOf(order, 'pickup') : null;
        const body = pickup?.address ?? pickup?.street1 ?? translate('Smayta.offer.hintOpen');
        startRinging(offer.key, { title: translate(offer.kind === 'exclusive' ? 'Smayta.offer.titleExclusive' : 'Smayta.offer.titleOpen'), body }, seconds);
        updateRinging(offer.key, seconds);
    }, [offer?.key, seconds, order, quiet]);

    // Leerla en voz alta, una vez, cuando ya se sabe adónde va.
    useEffect(() => {
        if (!offer || !order || quiet || spoken.current === offer.key) return;
        spoken.current = offer.key;
        speak(offerSpeech(offer, detailsOf(order, location), secondsLeft(offer, Date.now()), hideAmounts));
    }, [offer?.key, order, quiet]);

    // Al silenciarla, contestarla, caducar o llegar otra se calla también la voz.
    useEffect(() => {
        if (!offer || quiet || spoken.current !== offer.key) stopSpeaking();
    }, [offer?.key, quiet]);

    // Caducada: la abierta sigue en la lista; la exclusiva ya es de otro.
    useEffect(() => {
        if (offer && seconds <= 0) {
            handled.current.add(offer.key);
            if (offer.kind === 'exclusive') {
                setExclusive(null);
                toast.info(translate('Smayta.offer.expired'));
                expired.current = !quiet;
                reloadCurrentOrders?.();
            }
            setOffer(null);
        }
    }, [offer, seconds]);

    // Después de callar la oferta, para que el aviso no se corte.
    useEffect(() => {
        if (offer || !expired.current) return;
        expired.current = false;
        speak(translate('Smayta.offer.expired'));
    }, [offer]);

    useEffect(
        () => () => {
            stopRinging();
            stopSpeaking();
        },
        []
    );

    const close = useCallback(
        (o: IncomingOffer) => {
            handled.current.add(o.key);
            stopRinging();
            if (o.kind === 'exclusive') setExclusive(null);
            setOffer(null);
        },
        [setOffer]
    );

    const handleAccept = useCallback(async () => {
        if (!offer || accepting) return;
        const current = offer;
        setAccepting(true);
        try {
            const target = order ?? (await fleetbase.orders.findRecord(current.orderId));
            // En exclusiva ya es suyo: empezarlo es aceptarlo. Abierta: se lo asigna al empezar.
            const started = current.kind === 'exclusive' ? await target.start() : await target.start({ assign: driver.id });
            close(current);
            reloadNearbyOrders?.();
            reloadCurrentOrders?.();
            reloadActiveOrders?.();
            navigation.navigate('DriverTaskTab', { screen: 'Order', params: { order: (started ?? target).serialize() } });
        } catch (error: any) {
            console.warn('[Oferta] No se pudo aceptar:', error);
            close(current);
            toast.error(translate('Smayta.offer.tooLate'));
            reloadNearbyOrders?.();
            reloadCurrentOrders?.();
        } finally {
            setAccepting(false);
        }
    }, [offer, order, accepting, driver?.id, fleetbase]);

    const handleDecline = useCallback(async () => {
        if (!offer || declining) return;
        const current = offer;
        if (current.kind === 'open') {
            setDimissedOrders?.((prev: string[]) => [...prev, current.orderId]);
            close(current);
            return;
        }
        setDeclining(true);
        try {
            if (current.offerId) await smayta.rechazarOferta(current.offerId);
            close(current);
            reloadCurrentOrders?.();
        } catch (error) {
            // Ya caducada o contestada: para él es lo mismo.
            close(current);
            toast.error(smaytaErrorMessage(error));
        } finally {
            setDeclining(false);
        }
    }, [offer, declining]);

    if (!offer) return null;
    return (
        <OfferAlert
            // Otra oferta empieza de cero, con el mapa pequeño.
            key={offer.key}
            offer={offer}
            details={order ? detailsOf(order, location) : null}
            earnings={earnings}
            route={route ?? null}
            routeLoading={route === undefined}
            driver={origin}
            seconds={seconds}
            fraction={remainingFraction(offer, now)}
            accepting={accepting}
            declining={declining}
            muted={muted}
            hideAmounts={hideAmounts}
            onToggleMute={() => setMutedKey(muted ? null : offer.key)}
            onAccept={handleAccept}
            onDecline={handleDecline}
        />
    );
};

export default OfferAlertHost;
