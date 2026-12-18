import { driverConnectionAvailable } from './smayta-country-profile';

export const DRIVER_ISSUER_KEY = 'driver_session_issuer';
export const isDriverSessionToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}\|[A-Za-z0-9]{20,256}$/.test(value);
export const profileFromConfig = get => Object.fromEntries(['DEFAULT_COUNTRY','APP_IDENTIFIER','APP_LINK_PREFIX','SMAYTA_ENTORNO','SMAYTA_API_URL','SMAYTA_WEB_URL','FLEETBASE_HOST','SOCKETCLUSTER_HOST','SOCKETCLUSTER_PORT','SOCKETCLUSTER_SECURE'].map(key=>[key,get(key,'')]));

export function driverIssuer(get) {
    const profile=profileFromConfig(get);
    if(!driverConnectionAvailable(profile))return null;
    return {country:String(profile.DEFAULT_COUNTRY).toLowerCase(),api:String(profile.SMAYTA_API_URL).replace(/\/+$/,''),fleetbase:String(profile.FLEETBASE_HOST).replace(/\/+$/,''),socket:String(profile.SOCKETCLUSTER_HOST)};
}
export function driverSessionReady(token,driver,issuer,get){
    const expected=driverIssuer(get);
    return Boolean(expected&&isDriverSessionToken(token)&&driver&&typeof driver.id==='string'&&driver.token===token&&issuer&&Object.keys(expected).every(key=>issuer[key]===expected[key]));
}
export function persistDriverSession(storage,result,get){
    const issuer=driverIssuer(get);
    if(!issuer||result.country!==issuer.country||result.fleetbase_url!==issuer.fleetbase||!result.driver?.id||!isDriverSessionToken(result.driver.token))throw Error('SMAYTAGO_SESSION_INVALID');
    // El token se escribe al final: nunca se monta la sesión con la ficha anterior.
    storage.remove('_driver_token');storage.remove('organizations');storage.remove('driver');
    storage.set(DRIVER_ISSUER_KEY,issuer);storage.set('driver',result.driver);storage.set('_driver_token',result.driver.token);
}
/** Borra la sesión del conductor (token, ficha, organizaciones y emisor); la cuenta Smayta no se toca. */
export function clearDriverSession(storage){
    for(const key of ['_driver_token','driver','organizations',DRIVER_ISSUER_KEY])storage.remove(key);
}
