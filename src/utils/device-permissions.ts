/** SmaytaGo: los permisos del teléfono que usa la app, para qué y si están dados. */
import { Platform } from 'react-native';
import { check, checkNotifications, PERMISSIONS, request, requestNotifications, RESULTS } from 'react-native-permissions';

export type PermissionKey = 'location' | 'background' | 'notifications' | 'camera' | 'photos';
export type PermissionState = 'granted' | 'limited' | 'denied' | 'blocked' | 'unavailable';

const ios = Platform.OS === 'ios';

/** Los avisos van por su propia función. Android elige fotos sin permiso, y sigue la ubicación con un aviso fijo. */
const NATIVE: Partial<Record<PermissionKey, any>> = ios
    ? { location: PERMISSIONS.IOS.LOCATION_WHEN_IN_USE, background: PERMISSIONS.IOS.LOCATION_ALWAYS, camera: PERMISSIONS.IOS.CAMERA, photos: PERMISSIONS.IOS.PHOTO_LIBRARY }
    : { location: PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION, camera: PERMISSIONS.ANDROID.CAMERA };

export const PERMISSION_KEYS: PermissionKey[] = ios ? ['location', 'background', 'notifications', 'camera', 'photos'] : ['location', 'notifications', 'camera'];

const stateOf = (result: string): PermissionState => {
    if (result === RESULTS.GRANTED) return 'granted';
    if (result === RESULTS.LIMITED) return 'limited';
    if (result === RESULTS.BLOCKED) return 'blocked';
    return result === RESULTS.UNAVAILABLE ? 'unavailable' : 'denied';
};

export async function readPermission(key: PermissionKey): Promise<PermissionState> {
    if (key === 'notifications') return stateOf((await checkNotifications()).status);
    return stateOf(await check(NATIVE[key]));
}

export async function askPermission(key: PermissionKey): Promise<PermissionState> {
    if (key === 'notifications') return stateOf((await requestNotifications(['alert', 'sound', 'badge'])).status);
    return stateOf(await request(NATIVE[key]));
}
