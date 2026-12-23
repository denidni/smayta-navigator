const load = (country) => {
    jest.resetModules();
    jest.doMock('../src/utils/index', () => ({ config: (key, fallback) => ({ DEFAULT_COUNTRY: country, SMAYTA_WEB_URL: 'https://smayta.test' }[key] ?? fallback) }));
    jest.doMock('../src/utils/storage', () => ({ getString: () => null, setString: () => {}, remove: () => {} }));
    jest.doMock('../src/utils/localize', () => ({ getLocale: () => 'es' }));
    return require('../src/utils/smayta-api');
};

describe.each([
    ['ES', 'es'],
    ['DZ', 'dz'],
])('páginas de la web de Smayta en %s', (country, path) => {
    it('los puntos de recarga se abren directos en su país, sin pasar por la cuenta', () => {
        expect(load(country).smaytaWebPageUrl('/puntos-recarga')).toBe(`https://smayta.test/${path}/puntos-recarga`);
    });
});
