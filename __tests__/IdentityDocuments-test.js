import {
    detectIdentity, detectLicense, identityBackReadable, identityFrontReadable, licenseBackReadable, licenseFrontReadable, readNin,
} from '../src/utils/identity-documents';
import { checkDigit } from '../src/utils/mrz';

// Solo datos de ejemplo de la OACI (ERIKSSON / UTO) y números inventados.
const td1 = (code, country, number = 'D23145890') => {
    const l1 = `${code}${country}${number}${checkDigit(number)}`.padEnd(30, '<');
    const birth = '740812';
    const expiry = '340415';
    const l2body = `${birth}${checkDigit(birth)}F${expiry}${checkDigit(expiry)}${country}`.padEnd(29, '<');
    const composite = checkDigit(l1.slice(5) + l2body.slice(0, 7) + l2body.slice(8, 15) + l2body.slice(18, 29));
    return `${l1}\n${l2body}${composite}\n${'ERIKSSON<<ANNA<MARIA'.padEnd(30, '<')}`;
};
const PASSPORT = (country) => {
    const l1 = `P<${country}ERIKSSON<<ANNA<MARIA`.padEnd(44, '<');
    const number = 'L898902C3';
    const personal = 'ZE184226B<<<<<';
    const body = `${number}${checkDigit(number)}${country}740812${checkDigit('740812')}F340415${checkDigit('340415')}${personal}${checkDigit(personal)}`;
    return `${l1}\n${body}${checkDigit(body.slice(0, 10) + body.slice(13, 20) + body.slice(21, 43))}`;
};

test('país y tipo del documento sin elegirlos', () => {
    expect(detectIdentity('DOCUMENTO NACIONAL DE IDENTIDAD 99999999R', td1('ID', 'ESP'))).toEqual({ country: 'ES', document_type: 'dni' });
    expect(detectIdentity('PERMISO DE RESIDENCIA', td1('IR', 'ESP'))).toEqual({ country: 'ES', document_type: 'nie' });
    expect(detectIdentity('', td1('ID', 'DZA'))).toEqual({ country: 'DZ', document_type: 'cni' });
    expect(detectIdentity(PASSPORT('ESP'), '')).toEqual({ country: 'ES', document_type: 'passport' });
    expect(detectIdentity(PASSPORT('DZA'), '')).toEqual({ country: 'DZ', document_type: 'passport' });
    // Pasaporte de un país que la app no conoce: el del conductor.
    expect(detectIdentity(PASSPORT('XXA'), '', 'ES')).toEqual({ country: 'ES', document_type: 'passport' });
    // Sin MRZ, por el texto de la tarjeta.
    expect(detectIdentity('DOCUMENTO NACIONAL DE IDENTIDAD', '')).toEqual({ country: 'ES', document_type: 'dni' });
    expect(detectIdentity('NADA', '')).toBeNull();
});

test('un carné no vale como documento de identidad, y su MRZ «DL» se reconoce', () => {
    const dl = td1('DL', 'DZA', 'A00000001');
    expect(identityBackReadable(dl)).toBe(false);
    expect(identityBackReadable(td1('ID', 'DZA'))).toBe(true);
    expect(licenseBackReadable(dl)).toBe(true);
    expect(identityFrontReadable('PERMISO DE CONDUCCIÓN\nDOCUMENTO NACIONAL 99999999R')).toBe(false);
});

test('el NIN argelino se lee del anverso', () => {
    expect(readNin('Rh: B+\n100000000000000001\n2030.01.01')).toBe('100000000000000001');
    expect(readNin('111111111111111111')).toBeNull();
    expect(readNin('123456789')).toBeNull();
});

const NOW = new Date('2026-12-18T00:00:00Z');

test('carné de España y de Argelia: anverso, reverso y caducidad', () => {
    const es = 'PERMISO DE CONDUCCIÓN\nREINO DE ESPAÑA\n3. 12.08.1974\n4a. 15.04.2019\n4b. 15.04.2033';
    expect(licenseFrontReadable(es, NOW)).toBe(true);
    expect(detectLicense(es, '', NOW)).toEqual({ country: 'ES', expires_at: '2033-04-15' });
    // Caducado o sin fecha que venga: no se hace la foto sola.
    expect(licenseFrontReadable('PERMISO DE CONDUCCIÓN\nESPAÑA\n4b. 15.04.2020', NOW)).toBe(false);

    const dz = 'DZ\nDRIVING LICENSE\n4a. 01.02.2020\n4b. 31.01.2030\n3. 12.08.1974';
    expect(licenseFrontReadable(dz, NOW)).toBe(true);
    expect(detectLicense(dz, td1('DL', 'DZA', 'A00000001'), NOW)).toEqual({ country: 'DZ', expires_at: '2030-01-31' });

    expect(licenseBackReadable('AM 15.04.19\nA1\nA2\nB 15.04.19\nC1\nD1')).toBe(true);
    expect(licenseBackReadable('B 15.04.19')).toBe(false);
});
