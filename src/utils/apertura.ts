/**
 * Tiempos de la animación de apertura (docs/apertura-apps.md del repositorio smayta). Todo en milisegundos
 * desde que empieza. Decididos por Halim el 26-12-2026: 1 segundo como máximo.
 */
export const DURACION = 1000;
export const S_DURACION = 600;
export const LETRAS_INICIO = 450;
export const LETRA_DURACION = 350;
export const LETRA_RETRASO = 40;
export const LETRA_DESPLAZAMIENTO = -12;

/**
 * - `completa`: la «S» entra girando y después las letras (iPhone).
 * - `nombre`: Android 12+ ya ha animado la «S» en la pantalla del sistema; aquí solo entran las letras.
 * - `quieta`: el logo entero sin moverse (Android anterior o «reducir movimiento»).
 */
export type Modo = 'completa' | 'nombre' | 'quieta';

export function modoApertura(os: string, version: number, reducirMovimiento: boolean): Modo {
    if (reducirMovimiento) return 'quieta';
    if (os !== 'android') return 'completa';
    return version >= 31 ? 'nombre' : 'quieta';
}

/** Momento en el que empieza cada modo: en `nombre`, cuando entra la primera letra. */
export const inicioDe = (modo: Modo) => (modo === 'completa' ? 0 : modo === 'nombre' ? LETRAS_INICIO : DURACION);

/** cubic-bezier(.2, .8, .2, 1): avance (0 a 1) para un tiempo de 0 a 1. */
export function curva(t: number): number {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const punto = (a: number, b: number, u: number) => 3 * a * u * (1 - u) ** 2 + 3 * b * u ** 2 * (1 - u) + u ** 3;
    let bajo = 0,
        alto = 1;
    for (let i = 0; i < 40; i++) {
        const u = (bajo + alto) / 2;
        if (punto(0.2, 0.2, u) < t) bajo = u;
        else alto = u;
    }
    return punto(0.8, 1, (bajo + alto) / 2);
}

const entre = (avance: number, puntos: readonly [number, number][]) => {
    for (let i = 1; i < puntos.length; i++) {
        const [a, va] = puntos[i - 1],
            [b, vb] = puntos[i];
        if (avance <= b) return va + ((vb - va) * (avance - a)) / (b - a);
    }
    return puntos[puntos.length - 1][1];
};
/** La «S» se pasa un poco (1,08 y 6°) al 70 % del recorrido y se asienta. Igual en `apertura_animada.xml`. */
export const escalaS = (ms: number) =>
    entre(curva(ms / S_DURACION), [
        [0, 0.4],
        [0.7, 1.08],
        [1, 1],
    ]);
export const giroS = (ms: number) =>
    entre(curva(ms / S_DURACION), [
        [0, -90],
        [0.7, 6],
        [1, 0],
    ]);
export const avanceLetra = (i: number, ms: number) => curva((ms - LETRAS_INICIO - i * LETRA_RETRASO) / LETRA_DURACION);

/** Tabla para `Animated.interpolate`: con un solo valor (el tiempo) se mueve todo en el hilo nativo. */
export function tabla(valor: (ms: number) => number, desde: number, hasta: number, pasos = 40) {
    const inputRange = Array.from({ length: pasos + 1 }, (_, i) => desde + ((hasta - desde) * i) / pasos);
    return { inputRange, outputRange: inputRange.map(valor), extrapolate: 'clamp' as const };
}
