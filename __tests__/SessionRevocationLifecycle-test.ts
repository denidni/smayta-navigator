import {signalNationalOnline,watchSessionRevocation} from '../src/utils/session-revocation-lifecycle';
const tick=()=>new Promise<void>(r=>setTimeout(r,0));
describe('Revocación pendiente al recuperar conexión',()=>{
 it('reintenta al abrir y al volver a primer plano, y libera el observador',async()=>{
  let calls=0,active!:()=>void,removed=0;
  const stop=watchSessionRevocation({country:'es',resume:async()=>{calls++},subscribeActive:cb=>{active=cb;return()=>{removed++}}});
  await tick();expect(calls).toBe(1);active();await tick();expect(calls).toBe(2);stop();active();signalNationalOnline('es');await tick();expect(calls).toBe(2);expect(removed).toBe(1);
 });
 it('una respuesta de otro país no provoca acceso ni revocación en esta instalación',async()=>{
  let calls=0;const stop=watchSessionRevocation({country:'dz',resume:async()=>{calls++},subscribeActive:()=>()=>{}});await tick();signalNationalOnline('es');await tick();expect(calls).toBe(1);signalNationalOnline('dz');await tick();expect(calls).toBe(2);stop();
 });
 it('no solapa intentos y puede reintentar después de un error de red',async()=>{
  let calls=0,release!:()=>void;const pause=new Promise<void>(r=>{release=r});
  const stop=watchSessionRevocation({country:'es',resume:async()=>{calls++;if(calls===1){await pause;throw Error('network')}},subscribeActive:()=>()=>{}});
  await tick();signalNationalOnline('es');signalNationalOnline('es');expect(calls).toBe(1);release();await tick();signalNationalOnline('es');await tick();expect(calls).toBe(2);stop();
 });
});
