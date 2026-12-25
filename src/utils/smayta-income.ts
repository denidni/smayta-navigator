/**
 * SmaytaGo: textos de los ingresos del conductor (`GET
 * /store/transporte/transportista/ingresos`, docs/transporte.md del repo de
 * Smayta). Las cuentas vienen hechas del servidor: aquí no se calcula dinero.
 */
import { getLocale, translate } from './localize';
import { formatMoney } from './smayta-order';
import type { IncomePeriod, IncomeTrip, MyIncome } from './smayta-api';

const INTL_LOCALE = { es: 'es-ES', en: 'en-GB', fr: 'fr-FR', ar: 'ar-DZ' };
/** La hora del país del conductor, aunque el teléfono tenga otra. */
const ZONE = { ES: 'Europe/Madrid', DZ: 'Africa/Algiers' };
/** Qué día es en el país del conductor (AAAA-MM-DD). */
export const todayIn = (country: string, now = new Date()) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: ZONE[country] ?? ZONE.ES, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const intl = () => INTL_LOCALE[getLocale()] ?? 'es-ES';

export const incomeMoney = (amount: number, currency: string) => formatMoney(amount, currency.toUpperCase());

/** Un día sin hora (AAAA-MM-DD): se lee en UTC para que no cambie con la hora del teléfono. */
const dayText = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intl(), { ...options, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

export const shortDay = (day: string) => dayText(day, { weekday: 'short', day: 'numeric', month: 'short' });

export function periodTitle(income: Pick<MyIncome, 'period' | 'from' | 'to'>): string {
    if (income.period === 'month') return dayText(income.from, { month: 'long', year: 'numeric' });
    if (income.period === 'week') return `${dayText(income.from, { day: 'numeric', month: 'short' })} - ${dayText(income.to, { day: 'numeric', month: 'short' })}`;
    return dayText(income.from, { weekday: 'long', day: 'numeric', month: 'long' });
}

export const timeAt = (iso: string, country: string) => new Intl.DateTimeFormat(intl(), { hour: '2-digit', minute: '2-digit', timeZone: ZONE[country] ?? ZONE.ES }).format(new Date(iso));

export const dateTimeAt = (iso: string, country: string) =>
    new Intl.DateTimeFormat(intl(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: ZONE[country] ?? ZONE.ES }).format(new Date(iso));

export const kmText = (km: number) => translate('Smayta.income.kmValue', { km: new Intl.NumberFormat(intl(), { maximumFractionDigits: 1 }).format(km) });

export const minutesText = (minutes: number) =>
    minutes < 60 ? translate('Smayta.income.minutes', { m: minutes }) : translate('Smayta.income.hours', { h: Math.floor(minutes / 60), m: minutes % 60 });

export const routeText = (trip: IncomeTrip) =>
    trip.from && trip.to ? translate('Smayta.income.route', { from: trip.from, to: trip.to }) : trip.to || trip.from || translate('Smayta.income.noRoute', { reference: trip.reference });

export const taxesLabel = (country: string) => translate(country === 'DZ' ? 'Smayta.income.taxesDZ' : 'Smayta.income.taxesES');

export type ReceiptLine = { key: string; label: string; value: string; money?: boolean; strong?: boolean };

/** Las líneas del recibo de un viaje, para la pantalla y para compartirlo. Solo salen los datos que se saben. */
export function receiptLines(trip: IncomeTrip, country: string, currency: string): ReceiptLine[] {
    const t = (key: string, vars?: object) => translate(`Smayta.income.${key}`, vars);
    const money = (key: string, label: string, amount: number, strong = false): ReceiptLine => ({ key, label, value: incomeMoney(amount, currency), money: true, strong });
    const e = trip.earnings;
    const lines: (ReceiptLine | null)[] = [
        { key: 'reference', label: t('receipt.reference'), value: trip.reference },
        trip.from ? { key: 'from', label: t('receipt.from'), value: trip.from } : null,
        trip.to ? { key: 'to', label: t('receipt.to'), value: trip.to } : null,
        trip.accepted_at ? { key: 'accepted', label: t('receipt.accepted'), value: dateTimeAt(trip.accepted_at, country) } : null,
        trip.started_at ? { key: 'started', label: t('receipt.started'), value: dateTimeAt(trip.started_at, country) } : null,
        { key: 'delivered', label: t('receipt.delivered'), value: dateTimeAt(trip.delivered_at, country) },
        trip.km !== null ? { key: 'km', label: t('km'), value: kmText(trip.km) } : null,
        trip.minutes !== null ? { key: 'time', label: t('time'), value: minutesText(trip.minutes) } : null,
        { key: 'payment', label: t('receipt.payment'), value: t(trip.payment) },
    ];
    if (e) {
        if (e.customer_total !== null) lines.push(money('customerTotal', t('receipt.customerTotal'), e.customer_total));
        if (e.taxes !== null) lines.push(money('taxes', taxesLabel(country), e.taxes));
        lines.push(money('price', t('price'), e.price));
        lines.push(money('commission', t('commissionRate', { rate: e.commission_rate }), 0 - e.commission));
        if (e.withheld) lines.push(money('withheld', t('withheld'), 0 - e.withheld));
        if (e.charge) lines.push(money('charge', t('charge'), 0 - e.charge));
        lines.push(money('net', t(trip.status === 'paid' ? 'final' : 'estimated'), e.net, true));
    }
    return lines.filter((line): line is ReceiptLine => line !== null);
}

/** El recibo en texto, para enviarlo o guardarlo. */
export function receiptText(trip: IncomeTrip, country: string, currency: string): string {
    const e = trip.earnings;
    return [
        `SmaytaGo · ${translate('Smayta.titles.receipt')}`,
        ...receiptLines(trip, country, currency).map((line) => `${line.label}: ${line.value}`),
        ...(e?.adjusted ? [translate('Smayta.income.receipt.adjusted')] : []),
        ...(e ? [translate(trip.status === 'paid' ? 'Smayta.income.finalHint' : 'Smayta.income.estimatedHint')] : []),
        translate('Smayta.income.receipt.notInvoice'),
    ].join('\n');
}

export const emptyKey = (period: IncomePeriod) => `Smayta.income.empty${period === 'day' ? 'Day' : period === 'week' ? 'Week' : 'Month'}`;
