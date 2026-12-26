import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import ReactTestRenderer from 'react-test-renderer';
import { avanceLetra, DURACION, escalaS, giroS, LETRA_DURACION, LETRA_RETRASO, LETRAS_INICIO, modoApertura, S_DURACION } from '../src/utils/apertura';
import { ANCHO_LOGO, CAJA_LOGO, LETRAS, S } from '../src/utils/apertura-logo';

const mockHide = jest.fn(() => Promise.resolve());
jest.mock('react-native-bootsplash', () => ({ __esModule: true, default: { hide: (...args) => mockHide(...args) } }));

const read = (file) => readFileSync(join(__dirname, '..', file), 'utf8');

test('dura 1 segundo como mucho y acaba con el logo entero y quieto', () => {
    expect(LETRAS_INICIO + (LETRAS.length - 1) * LETRA_RETRASO + LETRA_DURACION).toBe(DURACION);
    expect(DURACION).toBeLessThanOrEqual(1000);
    expect([escalaS(0), escalaS(S_DURACION), giroS(0), giroS(S_DURACION)]).toEqual([0.4, 1, -90, 0]);
    LETRAS.forEach((_, i) => expect(avanceLetra(i, DURACION)).toBeCloseTo(1, 9));
});

test('Android anterior al 12 y «reducir movimiento» dejan el logo quieto', () => {
    expect(modoApertura('ios', 18, false)).toBe('completa');
    expect(modoApertura('android', 31, false)).toBe('nombre');
    expect(modoApertura('android', 30, false)).toBe('quieta');
    expect(modoApertura('ios', 18, true)).toBe('quieta');
});

test('el icono de Android 12+ lleva la «S» oficial en su sitio del logo', () => {
    const svg = read('assets/marca/logo-smayta-invertido-F2930D.svg');
    const xml = read('android/app/src/main/res/drawable-v31/apertura_animada.xml');
    expect(svg).toContain(S.d);
    expect(xml).toContain(S.d);
    const x = Number(xml.match(/android:translateX="([^"]+)"/)[1]);
    expect(x + (CAJA_LOGO.x * ANCHO_LOGO) / CAJA_LOGO.width).toBeCloseTo((288 - ANCHO_LOGO) / 2, 1);
    for (const file of ['android/app/src/main/res/values/colors.xml', 'src/components/Apertura.tsx']) expect(read(file)).toContain('#14202E');
});

test('se quita en cuanto la app está lista, sin esperar a la animación', async () => {
    const { Apertura, terminarApertura } = require('../src/components/Apertura');
    let renderer;
    await ReactTestRenderer.act(async () => {
        renderer = ReactTestRenderer.create(<Apertura />);
    });
    expect(renderer.toJSON()).not.toBeNull();
    // La pantalla del sistema se quita sin fundido.
    expect(mockHide).toHaveBeenCalledWith({ fade: false });
    await ReactTestRenderer.act(async () => terminarApertura());
    expect(renderer.toJSON()).toBeNull();
    await ReactTestRenderer.act(() => renderer.unmount());
});
