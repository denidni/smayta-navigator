import { translate } from './localize';
import { getSmaytaToken, smayta } from './smayta-api';
import { formatMoney } from './smayta-order';
import { cashBlockKey, prepaidStatus } from './smayta-prepaid';

/**
 * Por qué no puede aceptar ahora un viaje abierto (sin saldo o con efectivo
 * pendiente), o null. Fleetbase deja aceptar a quien recibió la oferta antes de
 * quedarse bloqueado, así que se pregunta a Smayta en el momento. Sin la cuenta
 * abierta o sin respuesta no se sabe y se deja seguir.
 */
export async function tripBlockReason(): Promise<string | null> {
    if (!getSmaytaToken()) return null;
    try {
        const cash = await smayta.efectivo();
        const { prepaid, owed, noTrips, missing } = prepaidStatus(cash);
        if (noTrips) {
            const money = (amount: number) => formatMoney(amount, (prepaid?.currency_code ?? 'eur').toUpperCase());
            return translate(owed > 0 ? 'Smayta.prepaid.owed' : 'Smayta.prepaid.blocked', { owed: money(owed), missing: money(missing) });
        }
        return cash?.blocked ? translate(cashBlockKey(cash)) : null;
    } catch {
        return null;
    }
}
