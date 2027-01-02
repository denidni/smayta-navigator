import { Vibration } from 'react-native';

/**
 * Viajes para personas en Argelia (docs/modulos/pasajeros-go.md del repo de
 * Smayta): el taxi se conecta, ve a los pasajeros cercanos, acepta su precio o
 * pide otro, y lleva el viaje hasta el final con el código del pasajero.
 */
export type RidePoint = { address_1: string; postal_code: string; city: string; lat: number; lng: number };
export type RideStatus = 'buscando' | 'acordado' | 'llegado' | 'en_curso' | 'terminado' | 'cancelado' | 'caducado';
type RideBase = { id: string; status: RideStatus; from: RidePoint; to: RidePoint; people: number; note: string | null; km: number; minutes: number; price: number; currency_code: string; passenger: string };
export type RideRequest = RideBase & { max_price: number; pickup_km: number; pickup_minutes: number; my_offer: { id: string; price: number } | null };
export type DriverRide = RideBase & { phone: string | null; commission: number | null };
export type MissingForRides = 'alta' | 'perfil' | 'cuenta' | 'documentos' | 'matricula' | 'saldo';
export type DriverRides = { enabled: boolean; missing: MissingForRides[]; online: boolean; ride: DriverRide | null; requests: RideRequest[] };
export type RideStep = { step: 'arrived' } | { step: 'start'; code: string } | { step: 'finish' } | { step: 'cancel' };

/** Cada cuánto se miran las solicitudes, y cada cuánto se manda la posición (el servidor la da por vieja a los 2 minutos). */
export const RIDES_REFRESH_MS = 5000;
// Más vieja que esto, una posición no dice dónde está el taxi. Deja margen a un reloj algo desajustado.
export const MAX_POSITION_AGE_MS = 2 * 60 * 1000;
export const RIDES_GIVE_UP_MS = 30_000;
export const RIDES_POSITION_MS = 20000;
/** Lo que sube o baja el precio cada toque, en dinares. */
export const RIDE_STEP = 50;

export const stepRidePrice = (price: number, delta: number, { price: min, max_price: max }: { price: number; max_price: number }) =>
    Math.min(max, Math.max(min, Math.round((price + delta * RIDE_STEP) / RIDE_STEP) * RIDE_STEP));

const KNOWN = ['rides_unavailable', 'ride_taken', 'ride_not_found', 'ride_price_low', 'ride_price_high', 'ride_step', 'ride_code', 'ride_code_locked', 'ride_cancel_closed', 'driver_alta', 'driver_perfil', 'driver_cuenta', 'driver_documentos', 'driver_matricula', 'driver_saldo', 'driver_offline', 'driver_busy'];
/** Clave del texto de un fallo de la API de viajes, o null si no es de los suyos. */
export const rideErrorKey = (code?: string): string | null => {
    if (!code || !KNOWN.includes(code)) return null;
    return code.startsWith('driver_') && !['driver_offline', 'driver_busy'].includes(code) ? `Smayta.rides.missing.${code.slice(7)}` : `Smayta.rides.errors.${code}`;
};

/** Avisa con vibración de las solicitudes que no estaban; devuelve las que hay ahora. */
export function alertNewRides(seen: Set<string> | null, requests: { id: string }[]): Set<string> {
    if (seen && requests.some((r) => !seen.has(r.id))) Vibration.vibrate([0, 400, 200, 400]);
    return new Set(requests.map((r) => r.id));
}

export const positionOf = (location: any): { lat: number; lng: number } | null => {
    const lat = Number(location?.coords?.latitude ?? NaN);
    const lng = Number(location?.coords?.longitude ?? NaN);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};
