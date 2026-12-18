import SmaytaSessionLifecycle from './src/components/SmaytaSessionLifecycle';
import React, { lazy, Suspense, useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import useStorage, { prepareSecureStorage, useSecureStorageReady } from './src/hooks/use-storage';
import { config } from './src/utils';
import { DRIVER_ISSUER_KEY, driverSessionReady } from './src/utils/driver-session';
import { resetTracking } from './src/utils/tracking-session';

const DriverApp=lazy(()=>Promise.resolve().then(()=>require('./CountryApp')));
const GuestApp=lazy(()=>Promise.resolve().then(()=>require('./GuestApp')));
// El token del conductor está cifrado: se abre su almacén antes de leer la sesión.
prepareSecureStorage();
/** Ningún cliente de Fleetbase se construye antes de recibir la sesión del conductor. */
export default function CountryEntry(){
    const ready=useSecureStorageReady();
    const [token]=useStorage('_driver_token'),[driver]=useStorage('driver'),[issuer]=useStorage(DRIVER_ISSUER_KEY),[locale]=useStorage('_locale',config('DEFAULT_LOCALE','en'));
    const signedIn=ready&&driverSessionReady(token,driver,issuer,config);
    // Sin sesión de conductor (al salir, por un 401 o al abrir sin ella) el GPS no
    // guarda token ni posiciones de nadie.
    useEffect(()=>{if(ready&&!signedIn)resetTracking();},[ready,signedIn]);
    if(!ready)return <View style={{flex:1,justifyContent:'center'}}><ActivityIndicator/></View>;
    return <View style={{flex:1,direction:locale==='ar'?'rtl':'ltr'}}><SmaytaSessionLifecycle/><Suspense fallback={<ActivityIndicator/>}>{signedIn?<DriverApp/>:<GuestApp/>}</Suspense></View>;
}
