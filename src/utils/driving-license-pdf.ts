import { PDFDocument } from 'pdf-lib';
import RNFS from 'react-native-fs';
import type { PhotoFile } from './smayta-api';

const localPath = (uri: string) => uri.startsWith('file://') ? decodeURIComponent(uri.slice(7)) : uri;

export async function drivingLicensePdf(front: string, back: string): Promise<string> {
    const pdf = await PDFDocument.create();
    for (const photo of [front, back]) {
        const image = photo.startsWith('iVBOR') ? await pdf.embedPng(photo) : await pdf.embedJpg(photo);
        const scale = Math.min(540 / image.width, 760 / image.height);
        const { width, height } = image.scale(scale);
        const page = pdf.addPage([width + 36, height + 36]);
        page.drawImage(image, { x: 18, y: 18, width, height });
    }
    const base64 = await pdf.saveAsBase64();
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    if (base64.length * 3 / 4 - padding > 5 * 1024 * 1024) throw new Error('driving_license_pdf_size');
    return base64;
}

export async function saveDrivingLicensePdf(front: PhotoFile, back: PhotoFile): Promise<PhotoFile> {
    const [a, b] = await Promise.all([front, back].map(file => RNFS.readFile(localPath(file.uri), 'base64')));
    const base64 = await drivingLicensePdf(a, b);
    const path = RNFS.CachesDirectoryPath + '/smayta-driving-license-' + Date.now() + '.pdf';
    await RNFS.writeFile(path, base64, 'base64');
    return { uri: 'file://' + path, name: 'carne-conducir.pdf', type: 'application/pdf' };
}

export async function removeDrivingLicensePdf(file: PhotoFile) {
    await RNFS.unlink(localPath(file.uri)).catch(() => undefined);
}
