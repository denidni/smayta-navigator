import React, { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SmaytaCountryGate } from './src/components/SmaytaCountryGate';
// Los clientes, sesiones y sockets se importan solo tras fijar el país.
const CountryApp = lazy(() => Promise.resolve().then(() => require('./CountryEntry')));
export default function App() {
    return <SmaytaCountryGate><Suspense fallback={<View style={{flex:1,justifyContent:'center'}}><ActivityIndicator /></View>}><CountryApp /></Suspense></SmaytaCountryGate>;
}
