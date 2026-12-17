import ImageResizer from '@bam.tech/react-native-image-resizer';
import { toByteArray } from 'base64-js';
import { decode } from 'jpeg-js';
import RNFS from 'react-native-fs';

export type PhotoWarning = 'dark' | 'light' | 'detail';
export type PhotoAssessment = PhotoWarning | 'clear' | 'unchecked';

export function warningFromPixels(data: Uint8Array, width: number, height: number): PhotoWarning | null {
    if (width < 2 || height < 2 || data.length !== width * height * 4) return null;
    const insetX = Math.floor(width / 8);
    const insetY = Math.floor(height / 8);
    const luminance = (i: number) => (data[i] * 54 + data[i + 1] * 183 + data[i + 2] * 19) / 256;
    let count = 0, dark = 0, light = 0, details = 0;
    for (let y = insetY; y < height - insetY - 1; y++) {
        for (let x = insetX; x < width - insetX - 1; x++) {
            const i = (y * width + x) * 4;
            const value = luminance(i);
            count++;
            if (value < 48) dark++;
            if (value > 242) light++;
            if (Math.abs(value - luminance(i + 4)) > 12 || Math.abs(value - luminance(i + width * 4)) > 12) details++;
        }
    }
    if (dark / count > 0.90) return 'dark';
    if (light / count > 0.98 && details / count < 0.015) return 'light';
    if (details / count < 0.008) return 'detail';
    return null;
}

export async function assessIdentityPhoto(uri: string): Promise<PhotoAssessment> {
    let thumbnail: string | undefined;
    try {
        const image = await ImageResizer.createResizedImage(uri, 320, 320, 'JPEG', 85, 0, undefined, false, { mode: 'contain' });
        thumbnail = image.path || undefined;
        if (!thumbnail) return 'unchecked';
        const meta = await RNFS.stat(thumbnail);
        if (Number(meta.size) > 256 * 1024) return 'unchecked';
        const encoded = await RNFS.readFile(thumbnail, 'base64');
        const decoded = decode(toByteArray(encoded), { useTArray: true, maxResolutionInMP: 1, maxMemoryUsageInMB: 16 });
        if (decoded.width < 2 || decoded.height < 2) return 'unchecked';
        return warningFromPixels(decoded.data, decoded.width, decoded.height) ?? 'clear';
    } catch {
        // La advertencia es una ayuda local. El flujo normal conserva su validación.
        return 'unchecked';
    } finally {
        if (thumbnail) await RNFS.unlink(thumbnail).catch(() => undefined);
    }
}
