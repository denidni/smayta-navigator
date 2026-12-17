import { createDriverAccess } from '../src/utils/driver-access';
import { driverIssuer,driverSessionReady,persistDriverSession,isDriverSessionToken } from '../src/utils/driver-session';
import { createDriverClient } from '../src/utils/driver-client';

test('valida seis dígitos antes de consultar la API y normaliza los dígitos locales', async () => {
 const fetcher = jest.fn(async url => response(url.endsWith('/verificar') ? result : meta));
 const access = createDriverAccess(get, fetcher);
 for (const invalid of ['', '12345', '1234567', '123a56']) {
  await expect(access.verify('challenge', invalid)).rejects.toThrow('SMAYTAGO_CODE_INVALID');
 }
 expect(fetcher).not.toHaveBeenCalled();
 await access.verify('challenge', '٠١۲٣۴٥');
 expect(JSON.parse(fetcher.mock.calls.at(-1)[1].body).code).toBe('012345');
});

const token='42|0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const env={DEFAULT_COUNTRY:'ES',APP_IDENTIFIER:'com.smayta.transporte',APP_LINK_PREFIX:'smaytatransporte',SMAYTA_ENTORNO:'produccion',SMAYTA_API_URL:'https://api.smayta.es',SMAYTA_WEB_URL:'https://smayta.es',FLEETBASE_HOST:'https://api-transporte.smayta.es',SOCKETCLUSTER_HOST:'socket-transporte.smayta.es',SOCKETCLUSTER_PORT:'443',SOCKETCLUSTER_SECURE:'true'};
const get=(key,fallback)=>env[key]??fallback;
const meta={country:'es',currency_code:'eur',enabled:true,fleetbase_url:env.FLEETBASE_HOST};
const result={...meta,driver:{id:'driver_fixture',phone:'+34699000001',token,name:'Conductor ficticio'}};
const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});

test('el teléfono y el código van solo a la API Smayta nacional y no llevan credenciales de organización',async()=>{
 const calls=[];
 const fetcher=jest.fn(async(url,options)=>{
  calls.push({url,options});
  if(url.endsWith('/vendor/alta/pais'))return response(meta);
  if(url.endsWith('/transporte-app/pais'))return response(meta);
  if(url.endsWith('/transporte-app/iniciar'))return response({...meta,challenge_id:'gologin_'+'a'.repeat(64),expires_in:300});
  return response(result);
 });
 const access=createDriverAccess(get,fetcher),challenge=await access.start('+34699000001');
 expect((await access.verify(challenge.challenge_id,'123456')).driver.token).toBe(token);
 for(const {url,options} of calls){
  expect(url.startsWith('https://api.smayta.es/')).toBe(true);
  expect(options.headers.authorization).toBeUndefined();expect(options.headers.Authorization).toBeUndefined();
  expect(options.credentials).toBe('omit');expect(options.redirect).toBe('error');
 }
});
test('un país o un Fleetbase distinto impiden enviar el teléfono',async()=>{
 const fetcher=jest.fn(async()=>response({...meta,country:'dz',currency_code:'dzd'}));
 await expect(createDriverAccess(get,fetcher).start('+34699000001')).rejects.toThrow();
 expect(fetcher.mock.calls.every(([,options])=>options.body===undefined)).toBe(true);
 const wrongRealm=jest.fn(async()=>response({...meta,fleetbase_url:'https://api-transporte.smayta.dz'}));
 await expect(createDriverAccess(get,wrongRealm).start('+34699000001')).rejects.toThrow('SMAYTAGO_LOGIN_UNAVAILABLE');
 expect(wrongRealm.mock.calls.every(([,options])=>options.body===undefined)).toBe(true);
});
test('la sesión requiere conductor, token personal y emisor de la instalación elegida',()=>{
 const issuer=driverIssuer(get);
 expect(driverSessionReady(token,result.driver,issuer,get)).toBe(true);
 expect(driverSessionReady('flb_live_not_a_driver',result.driver,issuer,get)).toBe(false);
 expect(driverSessionReady(token,result.driver,{...issuer,country:'dz'},get)).toBe(false);
 expect(driverSessionReady(token,result.driver,null,get)).toBe(false);
 expect(driverSessionReady(token,{...result.driver,token:'other'},issuer,get)).toBe(false);
});
test('persiste el token al final y conserva datos pendientes del conductor anterior',()=>{
 const values=new Map([['pending_driver_a',{position:1}],['_driver_token','old'],['driver',{id:'driver_a',token:'old'}]]),operations=[];
 const storage={remove:key=>{values.delete(key);operations.push(['remove',key]);},set:(key,value)=>{values.set(key,value);operations.push(['set',key]);}};
 persistDriverSession(storage,result,get);
 expect(operations[0]).toEqual(['remove','_driver_token']);expect(operations.at(-1)).toEqual(['set','_driver_token']);
 expect(values.get('pending_driver_a')).toEqual({position:1});
 expect(driverSessionReady(values.get('_driver_token'),values.get('driver'),values.get('driver_session_issuer'),get)).toBe(true);
 const change=jest.fn();expect(()=>persistDriverSession({set:change,remove:change},{...result,country:'dz'},get)).toThrow();expect(change).not.toHaveBeenCalled();
});
test('el SDK no se construye con claves de organización ni sin sesión',()=>{
 const SDK=jest.fn();
 expect(()=>createDriverClient('flb_live_not_a_driver',env.FLEETBASE_HOST,SDK)).toThrow('SMAYTAGO_SESSION_REQUIRED');
 expect(()=>createDriverClient('',env.FLEETBASE_HOST,SDK)).toThrow();expect(SDK).not.toHaveBeenCalled();
});
test('un 401 retira solo la sesión vigente y no publica Authorization en el error',async()=>{
 const clear=jest.fn(),adapter={get:jest.fn(async()=>{throw {response:{status:401},config:{headers:{Authorization:'Bearer '+token}}};})};
 const SDK=jest.fn(()=>({getAdapter:()=>adapter}));
 const client=createDriverClient(token,env.FLEETBASE_HOST,SDK,{currentToken:()=>token,onUnauthorized:clear,message:()=> 'Sign in again'});
 let caught;try{await client.getAdapter().get('orders');}catch(error){caught=error;}
 expect(clear).toHaveBeenCalledTimes(1);expect(caught.message).toBe('Sign in again');expect(JSON.stringify(caught)).not.toContain(token);expect(caught.config).toBeUndefined();
});
test('una respuesta tardía de la sesión anterior no cierra la nueva',async()=>{
 const clear=jest.fn(),adapter={post:jest.fn(async()=>{throw {response:{status:401}};})};
 const SDK=jest.fn(()=>({getAdapter:()=>adapter}));
 const client=createDriverClient(token,env.FLEETBASE_HOST,SDK,{currentToken:()=> '99|newSession012345678901234567890',onUnauthorized:clear});
 await expect(client.getAdapter().post('orders',{})).rejects.toThrow();expect(clear).not.toHaveBeenCalled();
});

test('la app aplica el mismo formato de sesión personal que la API nacional',()=>{
 expect(isDriverSessionToken(token)).toBe(true);
 expect(isDriverSessionToken('driver_42|0123456789abcdefghijklmnopqrstuvwxyz')).toBe(true);
 expect(isDriverSessionToken('42|0123456789abcdefghijk_mnopqrstuvwxyz')).toBe(false);
 expect(isDriverSessionToken('42|0123456789abcdefghijk-mnopqrstuvwxyz')).toBe(false);
 const SDK=jest.fn();expect(()=>createDriverClient('42|0123456789abcdefghijk_mnopqrstuvwxyz',env.FLEETBASE_HOST,SDK)).toThrow('SMAYTAGO_SESSION_REQUIRED');expect(SDK).not.toHaveBeenCalled();
});
