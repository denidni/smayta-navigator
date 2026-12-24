import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

/**
 * Vuelve a cargar los datos de la pantalla que se está viendo al volver a la app
 * y cuando `isStale` dice que ya no valen (por ejemplo, porque ha cambiado el día).
 */
export function useRefreshOnReturn(refresh: () => void, isStale?: () => boolean) {
    const focused = useIsFocused();
    const latest = useRef({ refresh, isStale });
    latest.current = { refresh, isStale };

    useEffect(() => {
        if (!focused) return;
        const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') latest.current.refresh();
        });
        const timer = setInterval(() => {
            if (AppState.currentState !== 'background' && latest.current.isStale?.()) latest.current.refresh();
        }, 60_000);
        return () => {
            subscription.remove();
            clearInterval(timer);
        };
    }, [focused]);
}
