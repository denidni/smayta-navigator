const {createGoAccountSession}=require('../src/utils/go-account-session');
const realm={country:'es',environment:'pruebas',api_origin:'https://api.2-29-220-121.sslip.io',app_kind:'smaytago'};
const sid='appses_'+'a'.repeat(64);
const token=(n=0)=>'header.'+Buffer.from(JSON.stringify({app_metadata:{smayta_app_session:sid},generation:n})).toString('base64url')+'.signature';
const response=(n=0)=>({...realm,session_id:sid,actor_type:'customer',actor_id:'cus_ficticio',token:token(n),refresh_token:'smayta_rt_ficticia_'+n,expires_in:900,refresh_expires_at:new Date(100000000).toISOString()});
function fixture(){
 let access=null,renew=null,legacy='legacy_ficticia',time=1000,fail=false,failAccess=false,handler=async()=>response();
 const calls=[];
 const make=()=>createGoAccountSession({realm,accessStore:{read:async()=>access,write:async v=>{if(fail||failAccess)throw Error('storage');access=v}},renewStore:{read:async()=>renew,write:async v=>{if(fail)throw Error('storage');renew=v}},legacy:{read:()=>legacy,remove:()=>{legacy=null}},nonce:()=> 'b'.repeat(64),deviceId:async()=> 'c'.repeat(64),post:async(...args)=>{calls.push(args);return handler(...args)},unauthorized:e=>e?.status===401,now:()=>time});
 return{make,calls,failAccess:()=>{failAccess=true},access:()=>access,renew:()=>renew,legacy:()=>legacy,fail:()=>{fail=true},advance:()=>{time+=900000},handler:f=>{handler=f},setAccess:v=>{access=v}};
}
describe('Cuenta SmaytaGo en almacenamiento seguro',()=>{
 it('migra la sesión antigua solo después de guardarla en el almacén seguro',async()=>{const f=fixture(),s=f.make();expect(s.peek()).toBeNull();await s.restore();expect(s.peek()).toBe('legacy_ficticia');expect(JSON.parse(f.access()).token).toBe('legacy_ficticia');expect(f.legacy()).toBeNull()});
 it('un fallo del almacén no borra el único acceso antiguo ni promete conservarlo',async()=>{const f=fixture(),s=f.make();f.fail();await expect(s.restore()).rejects.toThrow('storage');expect(f.legacy()).toBe('legacy_ficticia');expect(s.peek()).toBeNull()});
 it('no vuelve a la copia antigua si el registro seguro es inválido',async()=>{const f=fixture();f.setAccess('{incorrecto');await expect(f.make().restore()).rejects.toThrow('STORAGE_INVALID');expect(f.legacy()).toBe('legacy_ficticia');expect(f.calls).toHaveLength(0)});
 it('no restaura un registro seguro de otro país',async()=>{const f=fixture();f.setAccess(JSON.stringify({version:1,realm:{...realm,country:'dz'},closed:false,token:'otra'}));await expect(f.make().restore()).rejects.toThrow('STORAGE_INVALID');expect(f.calls).toHaveLength(0)});
 it('una autenticación primaria sin pase conserva compatibilidad sin crear refresh',async()=>{const f=fixture(),s=f.make();await s.primary({token:'nueva_legacy'});expect(s.peek()).toBe('nueva_legacy');expect(f.calls).toHaveLength(0);expect(f.renew()).toBeNull()});
 it('el pase primario crea una sesión de conductor Smayta, sin credenciales de organización',async()=>{const f=fixture(),s=f.make();await s.primary({token:'primaria',app_session_enrollment:'ticket'});expect(s.peek()).toBe(token());expect(f.calls[0][0]).toBe('/auth/app-sessions/session/enroll');expect(f.calls[0][1]).toMatchObject({ticket:'ticket',app_kind:'smaytago',device_id:'c'.repeat(64)});expect(f.calls[0][2]).toBe('primaria')});
 it('al reabrir renueva con la credencial segura, sin volver a pedir correo o teléfono',async()=>{const f=fixture();await f.make().primary({token:'primaria',app_session_enrollment:'ticket'});f.advance();f.handler(async()=>response(1));const restarted=f.make();expect(await restarted.access()).toBe(token(1));expect(f.calls[1][0]).toBe('/auth/app-sessions/token/refresh');expect(f.calls[1][2]).toBeUndefined()});
 it('un corte y reinicio conservan exactamente el nonce del intento',async()=>{const f=fixture();await f.make().primary({token:'primaria',app_session_enrollment:'ticket'});f.advance();f.handler(async()=>{throw Error('network')});await expect(f.make().access()).rejects.toThrow('network');const first=f.calls[1];f.handler(async()=>response(1));await f.make().access();expect(f.calls[2]).toEqual(first)});
 it('salir sin red conserva un marcador cerrado y no resucita la copia antigua',async()=>{const f=fixture(),s=f.make();await s.primary({token:'primaria',app_session_enrollment:'ticket'});f.handler(async()=>{throw Error('network')});await s.logout();expect(s.peek()).toBeNull();expect(JSON.parse(f.access()).closed).toBe(true);expect(await f.make().access()).toBeNull()});
 it('salir invalida una autenticación que estaba pendiente',async()=>{const f=fixture(),s=f.make();let release,started;const paused=new Promise(r=>{release=r}),ready=new Promise(r=>{started=r});f.handler(async()=>{started();await paused;return response()});const signing=s.primary({token:'primaria',app_session_enrollment:'ticket'});await ready;const closing=s.logout();release();await expect(signing).rejects.toThrow('APP_SESSION_CHANGED');await closing;expect(s.peek()).toBeNull();expect(JSON.parse(f.access()).closed).toBe(true)});
});

test('una autenticación primaria correcta permite reemplazar un registro seguro corrupto',async()=>{const f=fixture(),session=f.make();f.setAccess('{incorrecto');await session.primary({token:'primaria',app_session_enrollment:'ticket'});expect(session.peek()).toBe(token());expect(await session.access()).toBe(token());});

test('una respuesta de alta posterior a salir se revoca aunque nunca llegue a instalarse',async()=>{
 const f=fixture(),s=f.make();let release,entered;const paused=new Promise(r=>{release=r}),ready=new Promise(r=>{entered=r});
 f.handler(async()=>{entered();await paused;return response()});
 const signing=s.primary({token:'primaria',app_session_enrollment:'ticket'});await ready;const closing=s.logout();release();
 await expect(signing).rejects.toThrow('APP_SESSION_CHANGED');await closing;
 expect(f.calls.some(([path,body])=>path.endsWith('/token/revoke')&&body.refresh_token===response().refresh_token)).toBe(true);
 expect(s.peek()).toBeNull();
});
test('si falla la segunda escritura segura se revoca el alta ya instalada',async()=>{
 const f=fixture(),s=f.make();f.handler(async()=>{f.failAccess();return response()});
 await expect(s.primary({token:'primaria',app_session_enrollment:'ticket'})).rejects.toThrow('storage');
 expect(f.calls.some(([path,body])=>path.endsWith('/token/revoke')&&body.refresh_token===response().refresh_token)).toBe(true);
});
