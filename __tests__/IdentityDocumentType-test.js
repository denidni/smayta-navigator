import { documentTypeFromMrz } from '../src/utils/identity-result';
import { findMrz } from '../src/utils/mrz';

const base = { surname: 'ERIKSSON', given_names: 'ANNA MARIA' };

test('el tipo de documento sale de la MRZ', () => {
    expect(documentTypeFromMrz(null)).toBeNull();
    expect(documentTypeFromMrz({ ...base, document_code: 'IR', issuing_country: 'ESP' })).toBe('nie');
    expect(documentTypeFromMrz({ ...base, document_code: 'ID', issuing_country: 'ESP' })).toBe('dni');
    expect(documentTypeFromMrz({ ...base, document_code: 'ID', issuing_country: 'DZA' })).toBe('cni');
    expect(documentTypeFromMrz({ ...base, document_code: 'P', issuing_country: 'UTO' })).toBe('passport');
    expect(documentTypeFromMrz({ ...base, document_code: 'ID', issuing_country: 'UTO' })).toBeNull();
});

test('una K suelta entre rellenos «<<» no se queda en el nombre', () => {
    const mrz = findMrz('I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<K<<<<<<');
    expect(mrz).toMatchObject({ surname: 'ERIKSSON', given_names: 'ANNA MARIA' });
});
