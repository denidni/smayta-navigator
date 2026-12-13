// SPDX-License-Identifier: AGPL-3.0-or-later
import 'react-native-get-random-values';
import * as Keychain from 'react-native-keychain';
import {Platform} from 'react-native';
import {apiForCountry} from './smayta-country';
import {createGoAccountSession} from './go-account-session';
import type {SessionRealm} from './session-renewal';

type Get=(key:string,fallback?:unknown)=>unknown;
type Post=(path:string,body:unknown,token?:string)=>Promise<unknown>;
export function createSecureGoSession(get:Get,legacy:{read:()=>string|null;remove:()=>void},post:Post){
 const country=String(get('DEFAULT_COUNTRY','')).toLowerCase(),environment=String(get('SMAYTA_ENTORNO',''));
 if(!['es','dz'].includes(country)||!['pruebas','produccion'].includes(environment))throw Error('network');
 const api=apiForCountry(get),realm:SessionRealm={country:country as 'es'|'dz',environment:environment as 'pruebas'|'produccion',api_origin:new URL(api).origin,app_kind:'smaytago'};
 const base=String(get('APP_IDENTIFIER',''))+'.cuenta.'+environment+'.'+country+'.v1';
 const volatile=new Map<string,string>();
 const store=(suffix:string)=>{
  const service=base+'.'+suffix;
  return{
   read:async()=>{
    if(Platform.OS==='web')return volatile.get(service)??null;
    const result=await Keychain.getGenericPassword({service});
    return result===false?null:result.password;
   },
   write:async(value:string|null)=>{
    if(Platform.OS==='web'){if(value===null)volatile.delete(service);else volatile.set(service,value);return;}
    if(value===null){const deleted=await Keychain.resetGenericPassword({service});if(!deleted&&await Keychain.hasGenericPassword({service}))throw Error('storage');return;}
    const saved=await Keychain.setGenericPassword('smayta',value,{service,accessible:Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
    if(saved===false)throw Error('storage');
   }
  };
 };
 const random=()=>{const bytes=new Uint8Array(32);globalThis.crypto.getRandomValues(bytes);return Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('')};
 const device=store('dispositivo');
 return createGoAccountSession({realm,legacy,accessStore:store('acceso'),renewStore:store('renovacion'),nonce:random,
  deviceId:async()=>{const old=await device.read();if(old&&/^[a-f0-9]{64}$/.test(old))return old;const value=random();await device.write(value);return value;},
  post,unauthorized:e=>Boolean(e&&typeof e==='object'&&(e as {status?:number}).status===401)});
}
