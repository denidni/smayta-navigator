import { getSmaytaToken, setSmaytaToken, smayta } from '../src/utils/smayta-api';

const mockStored = {};
jest.mock('../src/utils/storage', () => ({
    getString: (key) => mockStored[key],
    setString: (key, value) => (mockStored[key] = value),
    remove: (key) => delete mockStored[key],
}));
jest.mock('../src/utils/index', () => ({ config: (_key, fallback) => fallback }));
jest.mock('../src/utils/smayta-country', () => ({ apiForCountry: () => 'https://api.test' }));
jest.mock('../src/utils/localize', () => ({ getLocale: () => 'es' }));

const response = (status) => ({ ok: status < 400, status, text: async () => '{}' });

describe('sesión de Smayta caducada', () => {
    const originalFetch = global.fetch;
    afterEach(() => (global.fetch = originalFetch));

    it('el 401 de la sesión de ahora la cierra', async () => {
        setSmaytaToken('a');
        global.fetch = jest.fn(async () => response(401));
        await expect(smayta.efectivo()).rejects.toMatchObject({ status: 401 });
        expect(getSmaytaToken()).toBeNull();
    });
    it('el 401 tardío de una sesión anterior no cierra la nueva', async () => {
        setSmaytaToken('a');
        let answer;
        global.fetch = jest.fn(() => new Promise((resolve) => (answer = resolve)));
        const old = smayta.efectivo();
        setSmaytaToken('b');
        answer(response(401));
        await expect(old).rejects.toMatchObject({ status: 401 });
        expect(getSmaytaToken()).toBe('b');
    });
});
