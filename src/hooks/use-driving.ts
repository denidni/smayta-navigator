import { useEffect, useState } from 'react';
import { useLocation } from '../contexts/LocationContext';
import { isDriving } from '../utils/smayta-safety';

/** ¿Está conduciendo? Al parar pueden dejar de llegar posiciones: por eso se mira también cada pocos segundos. */
export default function useDriving(): boolean {
    const { location } = useLocation();
    const [, tick] = useState(0);
    const driving = isDriving(location);
    useEffect(() => {
        if (!driving) return;
        const timer = setInterval(() => tick((n) => n + 1), 5000);
        return () => clearInterval(timer);
    }, [driving]);
    return driving;
}
