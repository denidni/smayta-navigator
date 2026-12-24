import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import I18n from 'i18n-js';
import OdometerNumber from '../src/components/OdometerNumber';
import { activityLabel, proofLabel, statusLabel } from '../src/utils/smayta-status';

// `format` usa de aquí solo comprobaciones de tipo; el resto carga módulos nativos.
jest.mock('../src/utils', () => ({}));
jest.mock('../src/utils/localize', () => ({ translate: (key, options) => require('i18n-js').t(key, options) }));

beforeAll(() => {
    I18n.fallbacks = true;
    I18n.defaultLocale = 'en';
    I18n.translations = { en: require('../translations/en.json'), fr: require('../translations/fr.json') };
    I18n.locale = 'fr';
});

it('traduce los estados conocidos y deja los demás como vienen', () => {
    expect(statusLabel('canceled')).toBe('Annulé');
    expect(statusLabel('in-progress')).toBe('En cours');
    expect(statusLabel('some_new_state')).toBe('Some New State');
});

it('traduce el paso del viaje y quita el detalle en inglés solo si lo conoce', () => {
    expect(activityLabel({ code: 'driver_enroute', status: 'Driver Enroute', details: 'Driver is on the way' })).toEqual({ title: 'En route vers la livraison' });
    expect(activityLabel({ code: 'customs', status: 'Customs', details: 'At customs' })).toEqual({ title: 'Customs', details: 'At customs' });
});

it.each([
    [1, 1],
    [12, 2],
    [0, 1],
    [-1, 1],
    [undefined, 1],
])('el contador de %s enseña %i cifras', async (value, digits) => {
    let tree;
    await ReactTestRenderer.act(async () => void (tree = ReactTestRenderer.create(<OdometerNumber value={value} />)));
    const shown = tree.root.findAll((node) => typeof node.props.digit === 'number').map((node) => node.props.digit);
    expect(shown).toHaveLength(digits);
    expect(Number(shown.join(''))).toBe(Math.max(0, value ?? 0));
    await ReactTestRenderer.act(async () => tree.unmount());
});

it('una distancia que falta no sale como «NaN km»', () => {
    const { formatMeters } = require('../src/utils/format');
    expect([undefined, null, NaN].map(formatMeters)).toEqual(['—', '—', '—']);
    expect([0, 900, 1500].map(formatMeters)).toEqual(['0 m', '900 m', '1.5 km']);
});

it('traduce la prueba de entrega', () => {
    expect(['Verified by Photo', 'Verified by Scan', 'Otra', null].map(proofLabel)).toEqual(['Photo', 'Code QR', 'Otra', '']);
});
