import { useMemo, useCallback } from 'react';
import Fleetbase from '@fleetbase/sdk';
import { useConfig } from '../contexts/ConfigContext';
import useStorage from './use-storage';
import { appKey } from '../utils/fleetbase-key';

// Sin clave el SDK falla al crearse: la app se cerraba antes de enseñar el aviso
// de configuración de BootScreen.
const createFleetbase = (key: unknown, host: string) => (typeof key === 'string' && key !== '' ? new Fleetbase(key, { host }) : null);

const useFleetbase = () => {
    const { resolveConnectionConfig } = useConfig();
    const FLEETBASE_KEY = appKey(resolveConnectionConfig('FLEETBASE_KEY'));
    const FLEETBASE_HOST = resolveConnectionConfig('FLEETBASE_HOST');

    const [authToken] = useStorage('_driver_token');

    // El cliente cambia en el mismo render que la credencial. Si cambiase después, lo primero que se pide al entrar
    // saldría todavía con la clave de la app, que solo vale para la entrada y el alta, y daría 401.
    const [fleetbase, error] = useMemo((): [Fleetbase | null, Error | null] => {
        try {
            return [createFleetbase(authToken || FLEETBASE_KEY, FLEETBASE_HOST), null];
        } catch (initializationError) {
            return [null, initializationError as Error];
        }
    }, [authToken, FLEETBASE_KEY, FLEETBASE_HOST]);

    // Para el conductor que acaba de entrar: su sesión aún no está en el almacén cuando se crea.
    const adapterFor = useCallback((token: string) => createFleetbase(token, FLEETBASE_HOST)?.getAdapter() ?? null, [FLEETBASE_HOST]);

    const hasFleetbaseConfig = useCallback(() => {
        // Vale la misma credencial con la que se crea el cliente: la sesión guardada o la clave.
        const credential = authToken || appKey(resolveConnectionConfig('FLEETBASE_KEY'));
        const FLEETBASE_HOST = resolveConnectionConfig('FLEETBASE_HOST');

        return typeof credential === 'string' && credential !== '' && typeof FLEETBASE_HOST === 'string' && FLEETBASE_HOST !== '';
    }, [authToken, resolveConnectionConfig]);

    // Memoize the adapter so that its reference only changes when the fleetbase instance updates.
    const adapter = useMemo(() => {
        if (!fleetbase) return null;
        return fleetbase.getAdapter();
    }, [fleetbase, authToken]);

    // Memoize the returned object to prevent unnecessary re-renders.
    const api = useMemo(
        () => ({
            fleetbase,
            adapter,
            error,
            hasFleetbaseConfig,
            adapterFor,
        }),
        [fleetbase, adapter, error, authToken, hasFleetbaseConfig, adapterFor]
    );

    return api;
};

export default useFleetbase;
