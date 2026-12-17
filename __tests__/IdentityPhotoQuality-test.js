import { assessIdentityPhoto, warningFromPixels } from '../src/utils/identity-photo-quality';
jest.mock('@bam.tech/react-native-image-resizer', () => ({
    createResizedImage: jest.fn().mockRejectedValue(new Error('Unavailable')),
}));
jest.mock('react-native-fs', () => ({}));

const width = 32, height = 32;
function pixels(value) {
    return Uint8Array.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : value(Math.floor(i / 4) % width));
}

test('detecta oscuridad, sobreexposición y falta de detalle sin rechazar una foto con contraste', () => {
    expect(warningFromPixels(pixels(() => 20), width, height)).toBe('dark');
    expect(warningFromPixels(pixels(() => 252), width, height)).toBe('light');
    expect(warningFromPixels(pixels(() => 130), width, height)).toBe('detail');
    expect(warningFromPixels(pixels(x => x % 4 < 2 ? 80 : 210), width, height)).toBeNull();
});

test('una foto que el dispositivo no puede evaluar no recibe un resultado verde', async () => {
    await expect(assessIdentityPhoto('file:///unavailable.jpg')).resolves.toBe('unchecked');
});
