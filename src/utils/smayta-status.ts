import { translate } from './localize';
import { titleize } from './format';

const key = (code: unknown) =>
    `Smayta.status.${String(code)
        .toLowerCase()
        .replace(/[\s-]+/g, '_')}`;

/** Estado en el idioma de la app; uno que no conocemos sale como lo manda Fleetbase. */
export const statusLabel = (status: unknown): string => translate(key(status), { defaultValue: titleize(String(status)) });

type Activity = { code?: string; status?: string; details?: string; _resolved_status?: string; _resolved_details?: string };

/** Paso del viaje. Fleetbase manda el nombre y el detalle en inglés: si conocemos el paso, sobra el detalle. */
export function activityLabel(activity: Activity): { title: string; details?: string } {
    const title = translate(key(activity.code), { defaultValue: '' });
    if (title) return { title };
    return { title: activity._resolved_status ?? activity.status ?? '', details: activity._resolved_details ?? activity.details };
}

/** Prueba de entrega: Fleetbase la guarda como «Verified by Signature», siempre en inglés. */
export function proofLabel(remarks: unknown): string {
    const kind = /(Signature|Photo|Scan)$/.exec(String(remarks ?? ''))?.[1];
    return kind ? translate(`Smayta.pod.${kind.toLowerCase()}`) : String(remarks ?? '');
}
