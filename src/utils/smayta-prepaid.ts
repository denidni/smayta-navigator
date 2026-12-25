import type { MyCash } from './smayta-api';

/**
 * Si el conductor puede recibir viajes según su dinero en Smayta, y cuánto le
 * falta. `owed`: la comisión de viajes ya entregados que el saldo no cubrió (se
 * cobra sola al recargar), además del mínimo.
 */
export function prepaidStatus(cash: MyCash | null | undefined) {
    const prepaid = cash?.prepaid ?? null;
    const owed = prepaid
        ? (cash?.deposits ?? []).filter((d) => d.status === 'pending' && d.currency_code === prepaid.currency_code).reduce((sum, d) => sum + (d.settle?.commission ?? 0), 0)
        : 0;
    const noTrips = !!prepaid && (prepaid.blocked || owed > 0);
    const missing = prepaid ? Math.max(0, owed + prepaid.min_balance - prepaid.balance) : 0;
    return { prepaid, owed, noTrips, missing };
}

/** Sin efectivo por ingresar, lo que le frena es el viaje en efectivo que lleva ahora. */
export const cashBlockKey = (cash: MyCash) => ((cash.deposits ?? []).some((d) => d.status === 'pending' || d.status === 'review') ? 'Smayta.cash.blocked' : 'Smayta.cash.onTrip');
