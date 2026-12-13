const {apiForCountry} = require('../src/utils/smayta-country');
const {configuration} = require('../scripts/configurar-pruebas.cjs');
const get = values => (key, fallback) => values[key] ?? fallback;
describe('Cuenta del conductor ligada al país de la app', () => {
    it.each(['es','dz'])('usa la configuración real de %s y rechaza el servidor del otro país', country => {
        const own = configuration(country), other = configuration(country === 'es' ? 'dz' : 'es');
        expect(apiForCountry(get(own))).toBe(own.SMAYTA_API_URL);
        expect(() => apiForCountry(get({...own, SMAYTA_API_URL:other.SMAYTA_API_URL}))).toThrow('network');
        expect(() => apiForCountry(get({...own, APP_IDENTIFIER:'com.smayta.transporte.dz'}))).toThrow('network');
        expect(() => apiForCountry(get({...own, SMAYTA_API_URL:undefined}))).toThrow('network');
    });
    it('no cae en España si falta configuración ni admite credenciales, queries o hosts ajenos en la URL', () => {
        const own = configuration('dz');
        expect(() => apiForCountry(get({}))).toThrow('network');
        for (const url of ['https://api.smayta.dz.evil.invalid','https://user:pass@api.smayta.dz','https://api.smayta.dz?token=x','https://api.smayta.dz#x','http://api.smayta.dz']) {
            expect(() => apiForCountry(get({...own, SMAYTA_API_URL:url}))).toThrow('network');
        }
        expect(apiForCountry(get({...own, SMAYTA_API_URL:'http://127.0.0.1:9000'}))).toBe('http://127.0.0.1:9000');
        expect(() => apiForCountry(get({...own, SMAYTA_ENTORNO:'produccion', SMAYTA_API_URL:'http://127.0.0.1:9000'}))).toThrow();
    });
});

test('la cuenta no transmite credenciales entre pruebas y producción del mismo país',()=>{const testing=configuration('es');expect(()=>apiForCountry(get({...testing,SMAYTA_API_URL:'https://api.smayta.es'}))).toThrow('network');expect(()=>apiForCountry(get({...testing,SMAYTA_ENTORNO:'produccion'}))).toThrow('network');expect(apiForCountry(get({...testing,SMAYTA_ENTORNO:'produccion',SMAYTA_API_URL:'https://api.smayta.es'}))).toBe('https://api.smayta.es');expect(()=>apiForCountry(get({...testing,SMAYTA_API_URL:testing.SMAYTA_API_URL+'/otra-ruta'}))).toThrow('network');});
