import { PDFDocument } from 'pdf-lib';
import { drivingLicensePdf, saveDrivingLicensePdf, removeDrivingLicensePdf } from '../src/utils/driving-license-pdf';
import RNFS from 'react-native-fs';
jest.mock('react-native-fs', () => ({
    CachesDirectoryPath: '/private/cache',
    readFile: jest.fn(), writeFile: jest.fn(), unlink: jest.fn(),
}));

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9oIuAAAAAASUVORK5CYII=';
const front = { uri: 'file:///path/front.png', name: 'front.png', type: 'image/png' };
const back = { uri: 'file:///path/back.png', name: 'back.png', type: 'image/png' };

test('el PDF tiene exactamente dos páginas y rechaza una segunda cara inválida', async () => {
    const pdf = await PDFDocument.load(await drivingLicensePdf(png, png));
    expect(pdf.getPageCount()).toBe(2);
    await expect(drivingLicensePdf(png, 'bad')).rejects.toThrow();
});

test('guarda el PDF en caché como binario y elimina solo el archivo compuesto', async () => {
    RNFS.readFile.mockResolvedValue(png);
    RNFS.unlink.mockResolvedValue(undefined);
    const file = await saveDrivingLicensePdf(front, back);
    expect(RNFS.readFile.mock.calls).toEqual([['/path/front.png', 'base64'], ['/path/back.png', 'base64']]);
    expect(file.type).toBe('application/pdf');
    const [path, data, encoding] = RNFS.writeFile.mock.calls[0];
    expect(encoding).toBe('base64');
    expect((await PDFDocument.load(data)).getPageCount()).toBe(2);
    await removeDrivingLicensePdf(file);
    expect(RNFS.unlink).toHaveBeenCalledWith(path);
});
