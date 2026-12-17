import type { VehicleKind } from './smayta-api';

/**
 * Perfiles de «Cómo quieres trabajar» (los mismos que `WORK_PROFILES` de la
 * API, packages/api/src/modules/transporte/alta.ts): en España los de Uber;
 * en Argelia los de Yassir y Yalidine. Aquí solo hace falta con qué vehículos
 * va cada uno; los documentos los dice el servidor.
 */
export const WORK_PROFILES: Record<'ES' | 'DZ', Record<string, VehicleKind[]>> = {
    ES: {
        fleet_delivery: ['bicycle', 'scooter', 'motorbike', 'car'],
        vtc_employee: ['car'],
        vtc_owner: ['car'],
        vd_owner: ['car', 'van'],
        vd_employee: ['van'],
        taxi_employee: ['car'],
        taxi_owner: ['car'],
    },
    DZ: {
        dz_vtc: ['car'],
        dz_taxi: ['car'],
        dz_food_delivery: ['bicycle', 'scooter', 'motorbike', 'car'],
        dz_parcels_city: ['motorbike', 'car'],
        dz_parcels_intercity: ['van', 'truck'],
    },
};

export const profilesFor = (country: 'ES' | 'DZ') => Object.keys(WORK_PROFILES[country]);

export const vehiclesFor = (country: 'ES' | 'DZ', profile: string | null): VehicleKind[] => (profile ? WORK_PROFILES[country][profile] ?? [] : []);

/** Con bici o patinete no hay matrícula. */
export const hasPlate = (vehicle: VehicleKind | null) => Boolean(vehicle && vehicle !== 'bicycle' && vehicle !== 'scooter');
