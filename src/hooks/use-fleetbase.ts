import { useMemo, useState, useEffect, useCallback } from 'react';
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

    const [error, setError] = useState<Error | null>(null);
    const [authToken] = useStorage('_driver_token');
    const [fleetbase, setFleetbase] = useState<Fleetbase | null>(() => createFleetbase(authToken || FLEETBASE_KEY, FLEETBASE_HOST));

    const hasFleetbaseConfig = useCallback(() => {
        // Vale la misma credencial con la que se crea el cliente: la sesión guardada o la clave.
        const credential = authToken || appKey(resolveConnectionConfig('FLEETBASE_KEY'));
        const FLEETBASE_HOST = resolveConnectionConfig('FLEETBASE_HOST');

        return typeof credential === 'string' && credential !== '' && typeof FLEETBASE_HOST === 'string' && FLEETBASE_HOST !== '';
    }, [authToken, resolveConnectionConfig]);

    useEffect(() => {
        const FLEETBASE_HOST = resolveConnectionConfig('FLEETBASE_HOST');
        const FLEETBASE_KEY = appKey(resolveConnectionConfig('FLEETBASE_KEY'));

        try {
            // If authToken is present, initialize a new Fleetbase instance with it,
            // otherwise fall back to the default configuration.
            setFleetbase(createFleetbase(authToken || FLEETBASE_KEY, FLEETBASE_HOST));
        } catch (initializationError) {
            setError(initializationError as Error);
        }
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
        }),
        [fleetbase, adapter, error, authToken, hasFleetbaseConfig]
    );

    return api;
};

export default useFleetbase;
