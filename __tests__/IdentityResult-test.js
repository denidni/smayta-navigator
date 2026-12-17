import { bestMrz, identityChecks, mrzReadable, readCan, readPermitClass, textFields } from '../src/utils/identity-result';
import { pickDirections, turnProgress, fitProblem, backToCenter } from '../src/utils/identity-liveness';

// Ejemplo TD1 de la OACI (documento 9303), nunca un documento real.
const TD1 = 'I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<';
const NOW = new Date('2010-06-01T12:00:00Z');

test('lee la MRZ de varias lecturas y se queda con la mejor', () => {
    const mrz = bestMrz(['texto sin MRZ', TD1.replace('6\n', '5\n'), TD1], NOW);
    expect(mrz).toMatchObject({ surname: 'ERIKSSON', given_names: 'ANNA MARIA', document_number: 'D23145890', sex: 'F', valid: true });
    expect(mrzReadable(TD1)).toBe(true);
    expect(mrzReadable('7408122F1204159UTO')).toBe(false);
});

test('los datos de texto llevan su marca solo cuando de verdad se comprueban', () => {
    const mrz = bestMrz([TD1], NOW);
    const fields = textFields({ mrz, documentType: 'id_card', assessments: [], liveness: true, now: NOW });
    const byKey = Object.fromEntries(fields.map(f => [f.key, f]));
    expect(byKey.documentNumber).toMatchObject({ value: 'D23145890', state: 'ok' });
    expect(byKey.birthDate).toMatchObject({ value: '12/8/74', state: 'ok' });
    expect(byKey.expiryDate).toMatchObject({ value: '15/4/12', state: 'ok' });
    expect(byKey.surname.state).toBe('unchecked');
    expect(byKey.age.value).toBe('35');
    expect(byKey.monthsToExpiry).toMatchObject({ value: '22', state: 'ok' });
    expect(byKey.supportNumber).toBeUndefined();
});

test('en el DNI y el TIE el número del documento es el de soporte, y se leen el CAN y la clase de permiso', () => {
    const tie = TD1.replace('I<UTO', 'IRESP').replace('F1204159UTO', 'F1204159DZA');
    const mrz = bestMrz([tie], NOW);
    const front = 'PERMISO DE RESIDENCIA\nRESI Y TRABAJO\nTEMPORAL RENOVADA\nAUT.TRABAJAR CTA.AJENA/PROP\n018197\nNIE: Y0000000Z';
    const keys = textFields({ mrz, documentType: 'nie', frontText: front, assessments: [], liveness: true, now: NOW }).map(f => f.key);
    expect(keys).toEqual(expect.arrayContaining(['supportNumber', 'cardAccessNumber', 'permitClass']));
    expect(readCan(front)).toBe('018197');
    expect(readPermitClass(front)).toBe('RESI Y TRABAJO\nTEMPORAL RENOVADA\nAUT.TRABAJAR CTA.AJENA/PROP');
});

test('comprobaciones: la cara y los hologramas quedan sin comprobar; el global no pasa si falla algo', () => {
    const mrz = bestMrz([TD1], NOW);
    const ok = identityChecks({ mrz, documentType: 'id_card', assessments: ['clear', 'clear', 'clear'], liveness: true, now: NOW });
    expect(ok).toMatchObject({ overall: 'ok', liveness: 'ok', faceMatch: 'unchecked', holograms: 'unchecked', photoMatch: 'unchecked',
        documentType: 'ok', textFields: 'ok', imageQuality: 'ok', authenticity: 'unchecked' });
    expect(identityChecks({ mrz, documentType: 'passport', assessments: ['clear'], liveness: true, now: NOW }).documentType).toBe('failed');
    expect(identityChecks({ mrz, documentType: 'id_card', assessments: ['dark'], liveness: true, now: NOW }).overall).toBe('failed');
    expect(identityChecks({ mrz, documentType: 'id_card', assessments: ['clear'], liveness: false, now: NOW }).overall).toBe('failed');
    const later = identityChecks({ mrz, documentType: 'id_card', assessments: ['clear'], liveness: true, now: new Date('2013-01-01') });
    expect(later.textFields).toBe('failed');
    expect(identityChecks({ mrz: null, documentType: 'dni', assessments: ['clear'], liveness: true }).overall).toBe('unchecked');
});

test('prueba de vida: tres lados distintos y el sentido del giro por la nariz', () => {
    const sides = pickDirections(() => 0.3);
    expect(new Set(sides).size).toBe(3);
    const base = { yaw: 0, pitch: 0, centered: true, noseX: 0, noseY: 0.5 };
    expect(turnProgress('right', { yaw: 14, pitch: 0, centered: false, noseX: 0.2, noseY: 0.5 }, base)).toBe(1);
    // Mismo ángulo, pero la nariz va al otro lado: no cuenta.
    expect(turnProgress('right', { yaw: 14, pitch: 0, centered: false, noseX: -0.2, noseY: 0.5 }, base)).toBe(0);
    expect(turnProgress('up', { yaw: 0, pitch: 9, centered: true, noseX: 0, noseY: 0.42 }, base)).toBe(1);
    expect(turnProgress('down', { yaw: 0, pitch: 9, centered: true, noseX: 0, noseY: 0.42 }, base)).toBe(0);
    expect(turnProgress('left', { yaw: 6, pitch: 0, centered: true, noseX: -0.2, noseY: 0.5 }, base)).toBeCloseTo(0.5);
    expect(turnProgress('left', null, base)).toBe(0);
});

test('encaje de la cara: acercarse, alejarse o centrar', () => {
    expect(fitProblem(null)).toBe('noFace');
    expect(fitProblem({ yaw: 0, pitch: 0, centered: true, size: 0.2 })).toBe('closer');
    expect(fitProblem({ yaw: 0, pitch: 0, centered: true, size: 0.9 })).toBe('farther');
    expect(fitProblem({ yaw: 20, pitch: 0, centered: true, size: 0.4 })).toBe('center');
    expect(fitProblem({ yaw: 2, pitch: 3, centered: true, size: 0.4 })).toBeNull();
    expect(backToCenter({ yaw: 3, pitch: 2, centered: true }, { yaw: 0, pitch: 0, centered: true })).toBe(true);
    expect(backToCenter({ yaw: 15, pitch: 2, centered: true }, { yaw: 0, pitch: 0, centered: true })).toBe(false);
});
