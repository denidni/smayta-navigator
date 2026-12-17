/**
 * Prueba de vida de la selfie: la cara se centra, se queda quieta y luego gira
 * la cabeza hacia tres lados elegidos al azar. Las medidas llegan del módulo
 * nativo (`readFacePose`): los ángulos de ML Kit y la posición de la nariz
 * respecto a los ojos en la imagen que ve la persona (`noseX`, `noseY`, en
 * distancias entre ojos), que da el sentido del giro.
 */
export type FacePose = {
    yaw: number;
    pitch: number;
    centered: boolean;
    size?: number;
    noseX?: number;
    noseY?: number;
};

export type TurnDirection = 'up' | 'down' | 'left' | 'right';
export const TURN_DIRECTIONS: TurnDirection[] = ['up', 'right', 'down', 'left'];

/** Tamaño de la cara (ancho respecto a la imagen) para que quepa bien en el círculo. */
export const FACE_MIN_SIZE = 0.28;
export const FACE_MAX_SIZE = 0.66;

/** Inclinación (arriba o abajo) que aún cuenta como «de frente» al empezar. */
export const PITCH_LIMIT = 28;

export type FitProblem = 'noFace' | 'closer' | 'farther' | 'center' | null;

export function fitProblem(pose: FacePose | null): FitProblem {
    if (!pose) return 'noFace';
    if (pose.size !== undefined && pose.size < FACE_MIN_SIZE) return 'closer';
    if (pose.size !== undefined && pose.size > FACE_MAX_SIZE) return 'farther';
    // La inclinación arriba o abajo depende de la altura del móvil: con el móvil algo bajo, mirar de frente da 20° o más.
    if (!pose.centered || Math.abs(pose.yaw) > 13 || Math.abs(pose.pitch) > PITCH_LIMIT) return 'center';
    return null;
}

/** Tres lados distintos, en orden aleatorio. */
export function pickDirections(random: () => number = Math.random): TurnDirection[] {
    const all = [...TURN_DIRECTIONS];
    for (let i = all.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [all[i], all[j]] = [all[j], all[i]];
    }
    return all.slice(0, 3);
}

/** Cuánto se ha girado hacia el lado pedido, de 0 a 1 (1 = giro suficiente). */
export function turnProgress(direction: TurnDirection, pose: FacePose | null, baseline: FacePose): number {
    if (!pose) return 0;
    const yaw = Math.abs(pose.yaw - baseline.yaw);
    const pitch = Math.abs(pose.pitch - baseline.pitch);
    const horizontal = direction === 'left' || direction === 'right';
    // Magnitud del giro (sin signo) y su sentido en la imagen, por la nariz.
    const angle = horizontal ? yaw / 12 : pitch / 8;
    let sense = 1;
    if (pose.noseX !== undefined && baseline.noseX !== undefined && pose.noseY !== undefined && baseline.noseY !== undefined) {
        const dx = pose.noseX - baseline.noseX;
        const dy = pose.noseY - baseline.noseY;
        const moved = horizontal ? (direction === 'right' ? dx : -dx) / 0.12 : (direction === 'up' ? -dy : dy) / 0.06;
        sense = moved <= 0 ? 0 : Math.min(1, moved);
    }
    return Math.max(0, Math.min(1, Math.min(angle, 1) * (sense >= 1 ? 1 : sense)));
}

/** Mira de frente otra vez, como al empezar (para la foto final). */
export function backToCenter(pose: FacePose | null, baseline: FacePose): boolean {
    return Boolean(pose && pose.centered && Math.abs(pose.yaw - baseline.yaw) <= 12 && Math.abs(pose.pitch - baseline.pitch) <= 15);
}

/** La media de varias medidas quietas: el punto de partida de los giros. */
export function averagePose(poses: FacePose[]): FacePose {
    const mean = (pick: (p: FacePose) => number | undefined) => {
        const values = poses.map(pick).filter((v): v is number => typeof v === 'number');
        return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
    };
    return {
        yaw: mean(p => p.yaw) ?? 0,
        pitch: mean(p => p.pitch) ?? 0,
        centered: true,
        size: mean(p => p.size),
        noseX: mean(p => p.noseX),
        noseY: mean(p => p.noseY),
    };
}

/** Quieta: entre dos medidas seguidas la cara casi no se mueve. */
export function steady(previous: FacePose | null, pose: FacePose | null): boolean {
    return Boolean(previous && pose && Math.abs(pose.yaw - previous.yaw) <= 4 && Math.abs(pose.pitch - previous.pitch) <= 4);
}
