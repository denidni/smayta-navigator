import { useEffect, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Platform, StatusBar, StyleSheet, View } from 'react-native';
import BootSplash from 'react-native-bootsplash';
import Svg, { Path } from 'react-native-svg';

import {
    avanceLetra,
    DURACION,
    escalaS,
    giroS,
    inicioDe,
    LETRA_DESPLAZAMIENTO,
    LETRA_DURACION,
    LETRA_RETRASO,
    LETRAS_INICIO,
    modoApertura,
    S_DURACION,
    tabla,
    type Modo,
} from '../utils/apertura';
import { ANCHO_LOGO, CAJA_LOGO, COLOR_PALABRA, COLOR_S, LETRAS, S, type Pieza } from '../utils/apertura-logo';

export const FONDO_APERTURA = '#14202E';
/** Si la carga se alarga, se enseña que la app sigue trabajando. */
const ESPERA_AVISO = 2000;

const ESCALA = ANCHO_LOGO / CAJA_LOGO.width;
const version = Number(Platform.Version) || 0;

let terminada = false;
let avisar: (() => void) | null = null;
/** La app ya puede enseñarse (`BootScreen`): quita la apertura en el acto, vaya por donde vaya. */
export function terminarApertura() {
    terminada = true;
    avisar?.();
}

function Trazo({ pieza, color }: { pieza: Pieza; color: string }) {
    const { x, y, width, height } = pieza.caja;
    return (
        <Svg width={width * ESCALA} height={height * ESCALA} viewBox={`${x} ${y} ${width} ${height}`}>
            <Path d={pieza.d} fill={color} />
        </Svg>
    );
}
const sitio = ({ caja }: Pieza) => ({ position: 'absolute' as const, left: (caja.x - CAJA_LOGO.x) * ESCALA, top: (caja.y - CAJA_LOGO.y) * ESCALA });

/**
 * Apertura con el logo de Smayta (docs/apertura-apps.md del repositorio smayta). Va por encima de toda la app mientras
 * carga y desaparece en cuanto está lista: nunca espera a que acabe la animación.
 */
export function Apertura() {
    const [visible, setVisible] = useState(!terminada);
    const [lenta, setLenta] = useState(false);
    // Antes de saber si hay «reducir movimiento» se pinta lo mismo que la pantalla del sistema, para que no haya salto.
    const [tiempo] = useState(() => new Animated.Value(Platform.OS === 'android' && version >= 31 ? LETRAS_INICIO : DURACION));

    useEffect(() => {
        let animacion: Animated.CompositeAnimation | undefined;
        let viva = true;
        avisar = () => setVisible(false);
        if (terminada) setVisible(false);
        // En iPhone y Android anterior al 12 la quita esta llamada; la animación empieza cuando ya se ve.
        Promise.all([AccessibilityInfo.isReduceMotionEnabled().catch(() => true), BootSplash.hide({ fade: false }).catch(() => undefined)]).then(([reducir]) => {
            if (!viva || terminada) return;
            const modo: Modo = modoApertura(Platform.OS, version, reducir);
            const desde = inicioDe(modo);
            tiempo.setValue(desde);
            if (desde >= DURACION) return;
            animacion = Animated.timing(tiempo, { toValue: DURACION, duration: DURACION - desde, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' });
            animacion.start();
        });
        const aviso = setTimeout(() => setLenta(true), ESPERA_AVISO);
        return () => {
            viva = false;
            avisar = null;
            animacion?.stop();
            clearTimeout(aviso);
        };
    }, [tiempo]);

    if (!visible) return null;
    return (
        <View style={styles.pagina}>
            <StatusBar barStyle='light-content' />
            <View accessible accessibilityRole='image' accessibilityLabel='Smayta' style={styles.logo}>
                <Animated.View
                    style={[
                        sitio(S),
                        {
                            transform: [
                                { rotate: tiempo.interpolate({ ...tabla(giroS, 0, S_DURACION), outputRange: tabla(giroS, 0, S_DURACION).outputRange.map((g) => `${g}deg`) }) },
                                { scale: tiempo.interpolate(tabla(escalaS, 0, S_DURACION)) },
                            ],
                        },
                    ]}
                >
                    <Trazo pieza={S} color={COLOR_S} />
                </Animated.View>
                {LETRAS.map((letra, i) => {
                    const desde = LETRAS_INICIO + i * LETRA_RETRASO;
                    const avance = tabla((ms) => avanceLetra(i, ms), desde, desde + LETRA_DURACION);
                    return (
                        <Animated.View
                            key={i}
                            style={[
                                sitio(letra),
                                {
                                    opacity: tiempo.interpolate(avance),
                                    transform: [{ translateX: tiempo.interpolate({ ...avance, outputRange: avance.outputRange.map((a) => LETRA_DESPLAZAMIENTO * (1 - a)) }) }],
                                },
                            ]}
                        >
                            <Trazo pieza={letra} color={COLOR_PALABRA} />
                        </Animated.View>
                    );
                })}
            </View>
            {lenta ? <ActivityIndicator color='#FFFFFF' style={styles.aviso} /> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    // Siempre de izquierda a derecha: el logo no se da la vuelta en árabe.
    pagina: { ...StyleSheet.absoluteFill, zIndex: 1000, elevation: 1000, alignItems: 'center', justifyContent: 'center', backgroundColor: FONDO_APERTURA, direction: 'ltr' },
    logo: { width: ANCHO_LOGO, height: CAJA_LOGO.height * ESCALA, direction: 'ltr' },
    aviso: { position: 'absolute', bottom: 96, alignSelf: 'center' },
});
