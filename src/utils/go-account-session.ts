import {managedSessionId} from './session-reference';
// SPDX-License-Identifier: AGPL-3.0-or-later
import {createSessionRenewal,type RememberedAccess,type SessionRealm} from './session-renewal';
type Primary={token:string;app_session_enrollment?:string};
type Store={read:()=>Promise<string|null>;write:(value:string|null)=>Promise<void>};
type Options={realm:SessionRealm;accessStore:Store;renewStore:Store;legacy:{read:()=>string|null;remove:()=>void};nonce:()=>string;deviceId:()=>Promise<string>;post:(path:string,body:unknown,token?:string)=>Promise<unknown>;unauthorized:(error:unknown)=>boolean;now?:()=>number};
const sameRealm=(a:SessionRealm,b:SessionRealm)=>['country','environment','api_origin','app_kind'].every(key=>a[key as keyof SessionRealm]===b[key as keyof SessionRealm]);
/** Protocolo cliente de cuenta propia. No contiene código de Medusa, Mercur ni Fleetbase. */
export function createGoAccountSession(d:Options){
 if(d.realm.app_kind!=='smaytago')throw Error('APP_SESSION_CONFIGURATION_INVALID');
 const renewal=createSessionRenewal({realm:d.realm,read:d.renewStore.read,write:d.renewStore.write,nonce:d.nonce,now:d.now,refresh:b=>d.post('/auth/app-sessions/token/refresh',b) as Promise<RememberedAccess>,revoke:async b=>{await d.post('/auth/app-sessions/token/revoke',b)},unauthorized:d.unauthorized});
 let memory:string|null=null,loaded:Promise<void>|null=null,revision=0,queue:Promise<unknown>=Promise.resolve(),locallyClosed=false;
 const run=<T>(fn:()=>Promise<T>)=>{const task=queue.then(fn,fn);queue=task.then(()=>undefined,()=>undefined);return task};
 const save=(token:string|null)=>d.accessStore.write(JSON.stringify({version:1,realm:d.realm,closed:token===null,token}));
 function restore():Promise<void>{
  if(loaded)return loaded;
  const expected=revision;
  loaded=(async()=>{
   const raw=await d.accessStore.read();let candidate:string|null=null;
   if(raw){
    let value:any;try{value=JSON.parse(raw)}catch{throw Error('APP_SESSION_STORAGE_INVALID')}
    if(value?.version!==1||!value.realm||!sameRealm(value.realm,d.realm)||typeof value.closed!=='boolean'||(!value.closed&&typeof value.token!=='string'))throw Error('APP_SESSION_STORAGE_INVALID');
    candidate=value.closed?null:value.token;
   }else{
    candidate=d.legacy.read();
    if(candidate){await save(candidate);d.legacy.remove()}
   }
   if(expected===revision&&!locallyClosed)memory=candidate;
  })().catch(error=>{loaded=null;throw error});return loaded;
 }
 return{
  resume:()=>renewal.flushRevocation(),
  peek:()=>memory,
  revision:()=>revision,
  beginPrimary:()=>++revision,
  restore,
  primary(payload:Primary,attempt?:number):Promise<void>{
   const expected=attempt??++revision;
   return run(async()=>{
    try{await restore();}catch{/* Una autenticación primaria nueva puede reemplazar su registro local ilegible. */}
    if(expected!==revision)throw Error('APP_SESSION_CHANGED');
    let issued:RememberedAccess|null=null;
    try {
    let token=payload.token;
    if(typeof token!=='string'||!token)throw Error('APP_SESSION_RESPONSE_INVALID');
    if(payload.app_session_enrollment){
     const response=await d.post('/auth/app-sessions/session/enroll',{ticket:payload.app_session_enrollment,app_kind:'smaytago',device_id:await d.deviceId(),device_label:'SmaytaGo',nonce:d.nonce()},payload.token) as RememberedAccess;
     issued=response;
     if(expected!==revision)throw Error('APP_SESSION_CHANGED');
     await renewal.install(response);token=response.token;
    }
    if(expected!==revision)throw Error('APP_SESSION_CHANGED');
    await save(token);d.legacy.remove();
    if(expected!==revision)throw Error('APP_SESSION_CHANGED');
    memory=token;locallyClosed=false;loaded=Promise.resolve();
    } catch(error) {
      if(issued)await renewal.discard(issued);
      throw error;
    }
   });
  },
  async access():Promise<string|null>{
   if(locallyClosed)return null;
   const expected=revision;await restore();if(expected!==revision)throw Error('APP_SESSION_CHANGED');
   const candidate=memory;if(!candidate)return null;
   const sid=managedSessionId(candidate);
   if(!sid)return candidate;
   const token=await renewal.access(sid);
   if(expected!==revision)throw Error('APP_SESSION_CHANGED');
   memory=token;return token;
  },
  logout():Promise<void>{
   ++revision;memory=null;locallyClosed=true;
   return run(async()=>{
    await save(null);d.legacy.remove();
    // El marcador cerrado impide restaurar una copia antigua aunque falle la red.
    await renewal.logout();
   });
  }
 };
}

