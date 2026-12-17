import { PermissionsAndroid, Platform } from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { pickPhoto } from '../src/components/SmaytaUi';
jest.mock('react-native-image-picker', () => ({ launchCamera: jest.fn(), launchImageLibrary: jest.fn() }));
jest.mock('../src/utils', () => ({ showActionSheet: jest.fn(), resizePhoto: async uri => uri }));
jest.mock('../src/utils/toast', () => ({ toast: { error: jest.fn() } }));
jest.mock('../src/utils/localize', () => ({ translate: key => key }));
jest.mock('../src/utils/smayta-api', () => ({ SmaytaApiError: Error }));
jest.mock('tamagui', () => ({}));

beforeEach(() => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
});
afterEach(() => jest.restoreAllMocks());

test('la cámara trasera se abre después del permiso de Android', async () => {
    const permission = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    launchCamera.mockImplementation(async (_, callback) => callback({ assets: [{ uri: 'file:///test/front.jpg' }] }));
    await expect(pickPhoto({ source: 'camera', name: 'carne-anverso' })).resolves.toMatchObject({ name: 'carne-anverso.jpg' });
    expect(permission).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.CAMERA);
    expect(launchCamera).toHaveBeenCalledWith(expect.objectContaining({ cameraType: 'back' }), expect.any(Function));
});

test('la galería sigue disponible si se deniega el permiso de cámara', async () => {
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    launchImageLibrary.mockImplementation(async (_, callback) => callback({ assets: [{ uri: 'file:///test/back.jpg' }] }));
    await expect(pickPhoto({ source: 'camera', name: 'carne-reverso' })).resolves.toBeNull();
    expect(launchCamera).not.toHaveBeenCalled();
    await expect(pickPhoto({ source: 'gallery', name: 'carne-reverso' })).resolves.toMatchObject({ uri: 'file:///test/back.jpg' });
});
