// TEMPORAL: la oferta con viajes de ejemplo (ver index.tsx).
// Con `import`, como la app: con `require` entraría otra copia de Tamagui, sin configurar.
import React, { useEffect, useState } from 'react';
import { Settings, Text, View } from 'react-native';
import BootSplash from 'react-native-bootsplash';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TamaguiProvider, Theme } from 'tamagui';
import OfferAlert from './src/components/OfferAlert';
import { ThemeProvider } from './src/contexts/ThemeContext';
import config from './tamagui.config';

const has = (flag: string) => String(Settings.get('escena')).split('-').includes(flag);
const locale = ['en', 'fr', 'ar'].find(has) ?? 'es';
const scheme = has('oscuro') ? 'dark' : 'light';

const dz = has('dz');
const cash = has('efectivo');
const TOTAL = 120;
type P = [number, number];
const [D, U, E]: P[] = dz
    ? [
          [36.748, 3.03],
          [36.756, 3.052],
          [36.722, 3.108],
      ]
    : [
          [39.977, -0.052],
          [39.986, -0.038],
          [39.971, 0.012],
      ];
const line = (a: P, b: P, n: number, w: number): P[] => [...Array(n + 1)].map((_, i) => [a[0] + ((b[0] - a[0]) * i) / n + Math.sin((i / n) * Math.PI * 2) * w, a[1] + ((b[1] - a[1]) * i) / n]);
const a = line(D, U, 12, 0.0015);
const b = line(U, E, 30, 0.003);
const cut = (p: P[], cuts: [number, number, string][]) => cuts.map(([from, to, speed]) => ({ speed, points: p.slice(from, to + 1) }));
const traffic = !has('sintrafico');
const route = has('sinruta')
    ? null
    : {
          traffic,
          to_pickup: { distance_m: 2300, duration_s: 470, segments: cut(a, traffic ? [[0, 7, 'normal'], [7, 12, 'slow']] : [[0, 12, 'normal']]) },
          trip: { distance_m: 8400, duration_s: 1290, segments: cut(b, traffic ? [[0, 9, 'normal'], [9, 14, 'jam'], [14, 19, 'slow'], [19, 30, 'normal']] : [[0, 30, 'normal']]) },
      };
const earnings = dz
    ? { currency_code: 'dzd', fare: 1683, taxes: 283, price: 1400, commission_rate: 10, commission: 140, net: 1260 }
    : { currency_code: 'eur', fare: 22.39, taxes: 3.89, price: 18.5, commission_rate: 10, commission: 1.85, net: 16.65 };
const place = (address: string, [lat, lng]: P) => ({ address, location: { type: 'Point', coordinates: [lng, lat] } });
const names = locale === 'ar' ? ['شارع ديدوش مراد 12، الجزائر', 'حي الموز 4، المحمدية، الجزائر'] : dz ? ['12 rue Didouche Mourad, Alger', 'Cité Les Bananiers 4, Mohammadia, Alger'] : ['Calle Mayor 12, Castelló de la Plana', 'Avenida del Mar 4, Grau de Castelló'];
const details = {
    pickup: place(names[0], U),
    dropoff: place(names[1], E),
    toPickup: 2100,
    tripDistance: 8000,
    payment: cash ? 'cash' : has('empresa') ? 'store' : 'paid',
    cash: cash ? { amount: dz ? 1683 : 22.39, currency: dz ? 'DZD' : 'EUR' } : null,
};

const Offer = () => {
    const [seconds, setSeconds] = useState(has('abierta') ? 30 : TOTAL);
    const [done, setDone] = useState('');
    useEffect(() => {
        BootSplash.hide();
        const tick = setInterval(() => setSeconds((s) => Math.max(1, s - 1)), 1000);
        return () => clearInterval(tick);
    }, []);
    if (done) {
        return (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' }}>
                <Text testID='resultado'>{done}</Text>
            </View>
        );
    }
    return (
        <OfferAlert
            offer={{ key: 'ejemplo', kind: has('abierta') ? 'open' : 'exclusive', orderId: 'order_ejemplo', offerId: null, deadline: 0, total: TOTAL }}
            details={details}
            earnings={has('sincuentas') ? null : earnings}
            route={route}
            routeLoading={false}
            driver={{ latitude: D[0], longitude: D[1] }}
            seconds={seconds}
            fraction={seconds / (has('abierta') ? 30 : TOTAL)}
            accepting={false}
            declining={false}
            onAccept={() => setDone('ACEPTADO')}
            onDecline={() => setDone('RECHAZADO')}
        />
    );
};
export default () => (
    <ThemeProvider>
        <TamaguiProvider config={config} theme={`${scheme}Smayta`}>
            <Theme name={`${scheme}Smayta`}>
                <SafeAreaProvider>
                    <Offer />
                </SafeAreaProvider>
            </Theme>
        </TamaguiProvider>
    </ThemeProvider>
);
