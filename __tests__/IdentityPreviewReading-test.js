import { isDocumentPreviewReadable } from '../src/utils/identity-preview-reading';

const passport = [
    'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
    'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
].join('\n');

const card = [
    'I<UTOD231458907<<<<<<<<<<<<<<<',
    '7408122F1204159UTO<<<<<<<<<<<6',
    'ERIKSSON<<ANNA<MARIA<<<<<<<<<<',
].join('\n');

test('exige los controles completos de una MRZ de tarjeta o pasaporte', () => {
    expect(isDocumentPreviewReadable(passport, 'front', true)).toBe(true);
    expect(isDocumentPreviewReadable(passport.replace(/0$/, '1'), 'front', true)).toBe(false);
    expect(isDocumentPreviewReadable(card, 'back', false)).toBe(true);
    expect(isDocumentPreviewReadable(card.replace('D23145890', 'D23145891'), 'back', false)).toBe(false);
    expect(isDocumentPreviewReadable('P<UTO\nL898902C36', 'front', true)).toBe(false);
});

test('el anverso requiere texto reconocible y no da verde a un número suelto', () => {
    expect(isDocumentPreviewReadable('DOCUMENTO NACIONAL DE IDENTIDAD\n99999999R', 'front', false)).toBe(true);
    expect(isDocumentPreviewReadable('123456789\n123456789012345678\n2032.01.01', 'front', false)).toBe(true);
    expect(isDocumentPreviewReadable('99999999R', 'front', false)).toBe(false);
});

test('lee una TIE con el NIE separado por el OCR y exige la letra correcta', () => {
    const label = 'RESIDENCE PERMIT / TITRE DE SÉJOUR\nNIE:';
    expect(isDocumentPreviewReadable(label + ' Y 999 99 99 G', 'front', false)).toBe(true);
    expect(isDocumentPreviewReadable(label + ' Y 999 99 99 R', 'front', false)).toBe(false);
    expect(isDocumentPreviewReadable('PERMISO DE RESIDENCIA\nNIE: Y9999999G', 'front', false)).toBe(true);
});
