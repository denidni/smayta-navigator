const {createSessionRenewal}=require('../src/utils/session-renewal');
const realm={country:'es',environment:'pruebas',api_origin:'https://es.example.invalid',app_kind:'smaytago'};
const sample=n=>({...realm,session_id:'appses_'+String(n).repeat(64),actor_type:'customer',actor_id:'cus_ficticio',token:'jwt-ficticio-suficientemente-largo-'+n,refresh_token:'smayta_rt_ficticia_'+n,expires_in:900,refresh_expires_at:new Date(Date.now()+86400000).toISOString()});
function fixture(){
 let saved=null,write=async value=>{saved=value},revoke=async()=>{};const revoked=[];
 const make=()=>createSessionRenewal({realm,read:async()=>saved,write:v=>write(v),nonce:()=> 'a'.repeat(64),refresh:async()=>sample(1),revoke:async body=>{revoked.push(body.refresh_token);await revoke(body)},unauthorized:()=>false});
 return{make,read:()=>saved,write:fn=>{write=fn},save:value=>{saved=value},revoked,revoke:fn=>{revoke=fn}};
}
test('revoca la sesión recién creada si no puede guardarla y conserva la anterior',async()=>{
 const f=fixture(),s=f.make();await s.install(sample(1));const previous=f.read();f.write(async()=>{throw Error('storage')});
 await expect(s.install(sample(2))).rejects.toThrow('storage');expect(f.read()).toBe(previous);expect(f.revoked).toContain(sample(2).refresh_token);
});
test('revoca la anterior solo después de guardar la nueva, sin borrar esta última',async()=>{
 const f=fixture(),s=f.make();await s.install(sample(1));f.revoke(async body=>{if(body.refresh_token===sample(1).refresh_token)expect(JSON.parse(f.read()).session.session_id).toBe(sample(2).session_id)});
 await s.install(sample(2));expect(f.revoked).toContain(sample(1).refresh_token);expect(await s.access()).toBe(sample(2).token);
});
test('salir mientras se guarda un alta no vuelve a abrir la sesión',async()=>{
 const f=fixture(),s=f.make();let release,entered,once=true;const paused=new Promise(r=>{release=r}),ready=new Promise(r=>{entered=r});
 f.write(async value=>{if(once){once=false;entered();await paused}f.save(value)});
 const signing=s.install(sample(1));await ready;const closing=s.logout();release();
 await expect(signing).rejects.toThrow('APP_SESSION_CHANGED');await closing;expect(await s.access()).toBeNull();
});
test('al volver la red se termina una revocación pendiente al consultar la sesión',async()=>{
 const f=fixture(),s=f.make();await s.install(sample(1));f.revoke(async()=>{throw Error('network')});await s.logout();expect(JSON.parse(f.read()).closing).toBe(true);
 f.revoke(async()=>{});expect(await f.make().access()).toBeNull();expect(f.read()).toBeNull();
});
test('nunca transmite la credencial de una respuesta de otro país u origen',async()=>{
 const f=fixture();await expect(f.make().install({...sample(1),country:'dz'})).rejects.toThrow('RESPONSE_INVALID');expect(f.revoked).toEqual([]);
});
