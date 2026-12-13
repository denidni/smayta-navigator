import SmaytaSessionLifecycle from './src/components/SmaytaSessionLifecycle';
import React, { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';
import useStorage from './src/hooks/use-storage';
import { config } from './src/utils';
import { DRIVER_ISSUER_KEY, driverSessionReady } from './src/utils/driver-session';

const DriverApp=lazy(()=>Promise.resolve().then(()=>require('./CountryApp')));
const GuestApp=lazy(()=>Promise.resolve().then(()=>require('./GuestApp')));
/** Ningún cliente de Fleetbase se construye antes de recibir la sesión del conductor. */
export default function CountryEntry(){
    const [token]=useStorage('_driver_token'),[driver]=useStorage('driver'),[issuer]=useStorage(DRIVER_ISSUER_KEY),[locale]=useStorage('_locale',config('DEFAULT_LOCALE','en'));
    return <View style={{flex:1,direction:locale==='ar'?'rtl':'ltr'}}><SmaytaSessionLifecycle/><Suspense fallback={<ActivityIndicator/>}>{driverSessionReady(token,driver,issuer,config)?<DriverApp/>:<GuestApp/>}</Suspense></View>;
}
