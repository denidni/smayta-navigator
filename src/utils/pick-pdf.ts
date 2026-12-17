import { errorCodes, isErrorWithCode, keepLocalCopy, pick, types } from '@react-native-documents/picker';
import RNFS from 'react-native-fs';
import type { PhotoFile } from './smayta-api';

const pdfType = 'application/pdf';

export async function pickPdf(maxMiB: number): Promise<PhotoFile | null> {
    try {
        const [file] = await pick({ type: [types.pdf], mode: 'import', allowMultiSelection: false });
        if (!file || !file.hasRequestedType || file.error) throw new Error('document_type_invalid');
        const limit = maxMiB * 1024 * 1024;
        if (file.size != null && file.size > limit) throw new Error('document_too_large');
        const name = 'smayta-document-' + Date.now() + '.pdf';
        const [copy] = await keepLocalCopy({ destination: 'cachesDirectory', files: [{ uri: file.uri, fileName: name }] });
        if (copy.status !== 'success') throw new Error('document_open_failed');
        const selected = { uri: copy.localUri, name: file.name || 'documento.pdf', type: pdfType };
        try {
            const info = await RNFS.stat(localPath(selected.uri));
            if (Number(info.size) > limit) throw new Error('document_too_large');
            return selected;
        } catch (error) {
            await removePickedPdf(selected);
            throw error;
        }
    } catch (error) {
        if (isErrorWithCode(error) && error.code === errorCodes.OPERATION_CANCELED) return null;
        throw error;
    }
}

const localPath = (uri: string) => uri.startsWith('file://') ? decodeURIComponent(uri.slice(7)) : uri;

export async function removePickedPdf(file: PhotoFile) {
    await RNFS.unlink(localPath(file.uri)).catch(() => undefined);
}
