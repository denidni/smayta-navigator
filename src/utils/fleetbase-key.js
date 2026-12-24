import { config } from './index';

/**
 * Clave de Fleetbase que puede usar la app. En pruebas solo vale el token de
 * plataforma (`flb_platform_`), que abre la entrada del conductor. Una clave de
 * organización (`flb_live_`, `flb_test_`) daría a quien abra el APK todos los
 * conductores y viajes: se trata como si no hubiera clave.
 */
export function appKey(key, entorno = config('SMAYTA_ENTORNO', '')) {
    if (typeof key !== 'string' || key === '') return '';
    if (entorno === 'pruebas' && !key.startsWith('flb_platform_')) return '';
    return key;
}
