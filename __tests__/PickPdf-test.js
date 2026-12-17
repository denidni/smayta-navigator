import { keepLocalCopy, pick } from '@react-native-documents/picker';
import RNFS from 'react-native-fs';
import { pickPdf, removePickedPdf } from '../src/utils/pick-pdf';
jest.mock('@react-native-documents/picker', () => ({
    types: { pdf: 'application/pdf' }, errorCodes: { OPERATION_CANCELED: 'cancelled' },
    isErrorWithCode: error => Boolean(error?.code), pick: jest.fn(), keepLocalCopy: jest.fn(),
}));
jest.mock('react-native-fs', () => ({ stat: jest.fn(), unlink: jest.fn() }));

beforeEach(() => {
    jest.resetAllMocks();
    RNFS.unlink.mockResolvedValue(undefined);
});
test('selecciona solo PDF y conserva el original en una copia temporal que puede eliminarse', async () => {
    pick.mockResolvedValue([{ uri: 'content://documents/test', hasRequestedType: true, name: 'alta.pdf', size: 1200 }]);
    keepLocalCopy.mockResolvedValue([{ status: 'success', localUri: 'file:///cache/alta.pdf' }]);
    RNFS.stat.mockResolvedValue({ size: 1200 });
    const file = await pickPdf(5);
    expect(pick).toHaveBeenCalledWith({ type: ['application/pdf'], mode: 'import', allowMultiSelection: false });
    expect(file).toEqual({ name: 'alta.pdf', type: 'application/pdf', uri: 'file:///cache/alta.pdf' });
    await removePickedPdf(file);
    expect(RNFS.unlink).toHaveBeenCalledWith('/cache/alta.pdf');
});

test('la cancelación no envía nada y un PDF demasiado grande no se copia', async () => {
    pick.mockRejectedValueOnce({ code: 'cancelled' });
    await expect(pickPdf(5)).resolves.toBeNull();
    pick.mockResolvedValueOnce([{ uri: 'content://documents/test', hasRequestedType: true, size: 6 * 1024 * 1024 }]);
    await expect(pickPdf(5)).rejects.toThrow('document_too_large');
    expect(keepLocalCopy).not.toHaveBeenCalled();
});
