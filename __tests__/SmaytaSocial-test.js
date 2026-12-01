const { createHash } = require('crypto');
const { botonesVisibles, bytesABase64url, desafioDe, esVuelta, leerVuelta, sha256Ascii, urlInicio } = require('../src/utils/smayta-social-url');

describe('entrar con Google, Apple o Facebook', () => {
    it('calcula el desafío PKCE como la API', () => {
        for (const v of ['', 'abc', 'x'.repeat(55), 'y'.repeat(64), 'z'.repeat(130)]) {
            expect(Buffer.from(sha256Ascii(v)).toString('hex')).toBe(createHash('sha256').update(v).digest('hex'));
        }
        const bytes = new Uint8Array(48).map((_, i) => (i * 37 + 11) % 256);
        const v = bytesABase64url(bytes);
        expect(v).toBe(Buffer.from(bytes).toString('base64url'));
        expect(desafioDe(v)).toBe(createHash('sha256').update(v).digest('base64url'));
    });

    it('sin LinkedIn y, en iPhone, nada sin Apple', () => {
        expect(botonesVisibles(['google', 'facebook'], true)).toEqual([]);
        expect(botonesVisibles(['google', 'facebook'], false)).toEqual(['google', 'facebook']);
        expect(botonesVisibles(['google', 'apple', 'linkedin'], true)).toEqual(['apple', 'google']);
    });

    it('arma la ida y lee la vuelta', () => {
        const url = urlInicio({ apiUrl: 'https://api.smayta.es/', proveedor: 'google', destino: 'smaytatransporte://entrar-social', desafio: 'D', idioma: 'fr' });
        expect(url).toBe('https://api.smayta.es/entrar-social/google/iniciar?quien=cliente&destino=smaytatransporte%3A%2F%2Fentrar-social&desafio=D&idioma=fr');
        expect(esVuelta('smaytatransporte://entrar-social?social_c=A', 'smaytatransporte://entrar-social')).toBe(true);
        expect(esVuelta('flbnavigator://configure?key=1', 'smaytatransporte://entrar-social')).toBe(false);
        expect(leerVuelta('smaytatransporte://entrar-social?social_c=AB-c_1')).toEqual({ codigo: 'AB-c_1' });
        expect(leerVuelta('smaytatransporte://entrar-social?social_error=conectar')).toEqual({ error: 'conectar' });
    });
});
