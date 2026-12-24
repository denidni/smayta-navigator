let mockLocale = 'es';
jest.mock('../src/utils/localize', () => ({ getLocale: () => mockLocale }));

import moment from 'moment';
import { calendarLocale } from '../src/utils/smayta-date';

const languages = {
    es: require('../translations/es.json'),
    en: require('../translations/en.json'),
    fr: require('../translations/fr.json'),
    ar: require('../translations/ar.json'),
};

describe('textos de la lista de viajes', () => {
    it.each(['status', 'tripCard', 'tripList'])('%s está completo en los cuatro idiomas', (block) => {
        const keys = Object.keys(languages.es.Smayta[block]);
        for (const texts of Object.values(languages)) {
            expect(Object.keys(texts.Smayta[block])).toEqual(keys);
            expect(Object.values(texts.Smayta[block]).every(Boolean)).toBe(true);
        }
    });

    it.each([
        ['es', 'diciembre 2026', 'jue'],
        ['fr', 'décembre 2026', 'jeu.'],
        ['ar', 'ديسمبر 2026', 'الخميس'],
        ['en', 'December 2026', 'Thu'],
    ])('el calendario sale en %s', (language, month, day) => {
        mockLocale = language;
        const { name, config } = calendarLocale();
        // Si no está ya dado de alta, updateLocale lo busca en un fichero y la app se cierra.
        expect(moment.locales()).toContain(name);
        moment.updateLocale(name, config);
        const date = moment('2026-12-24').locale(name);
        expect(date.format('MMMM YYYY')).toBe(month);
        expect(date.format('ddd')).toBe(day);
    });
});
