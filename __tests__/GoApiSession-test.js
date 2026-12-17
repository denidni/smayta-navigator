const mockStore=new Map();let mockFetchHandler;
jest.mock('../src/utils/index',()=>({config:(key,fallback)=>({DEFAULT_COUNTRY:'ES',APP_IDENTIFIER:'com.smayta.transporte.pruebas',SMAYTA_ENTORNO:'pruebas',SMAYTA_API_URL:'https://api.2-29-220-121.sslip.io',SMAYTA_PUBLISHABLE_KEY:'pk_ficticia'})[key]??fallback}));
jest.mock('../src/utils/storage',()=>({getString:key=>mockStore.get('legacy.'+key),remove:key=>mockStore.delete('legacy.'+key)}));
jest.mock('../src/utils/localize',()=>({getLocale:()=> 'es'}));
jest.mock('../src/utils/smayta-secure-session',()=>({createSecureGoSession:(_get,legacy,post)=>{
 const {createGoAccountSession}=require('../src/utils/go-account-session');
 const store=key=>({read:async()=>mockStore.get(key)??null,write:async v=>{if(v===null)mockStore.delete(key);else mockStore.set(key,v)}});
 return createGoAccountSession({realm:{country:'es',environment:'pruebas',api_origin:'https://api.2-29-220-121.sslip.io',app_kind:'smaytago'},legacy,accessStore:store('secure.access'),renewStore:store('secure.renew'),post,nonce:()=> 'b'.repeat(64),deviceId:async()=> 'c'.repeat(64),unauthorized:e=>e?.status===401});
}}));
const sid='appses_'+'a'.repeat(64),jwt='header.'+Buffer.from(JSON.stringify({app_metadata:{smayta_app_session:sid}})).toString('base64url')+'.signature';
const result=()=>({country:'es',environment:'pruebas',api_origin:'https://api.2-29-220-121.sslip.io',app_kind:'smaytago',session_id:sid,actor_id:'cus_ficticio',actor_type:'customer',token:jwt,refresh_token:'smayta_rt_ficticia',expires_in:900,refresh_expires_at:new Date(Date.now()+86400000).toISOString()});
const reply=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body,text:async()=>body===null?'':JSON.stringify(body)});
beforeEach(()=>{jest.resetModules();mockStore.clear();mockFetchHandler=async url=>url.endsWith('/vendor/alta/pais')?reply({country:'es',currency_code:'eur'}):url.includes('/auth/customer/emailpass')||url.includes('/entrar-social/canjear')?reply({token:'primaria_ficticia',app_session_enrollment:'ticket'}):url.endsWith('/session/enroll')?reply(result()):url.endsWith('/token/revoke')?reply(null,204):reply({customer:{id:'cus_ficticio'}});global.fetch=jest.fn((...args)=>mockFetchHandler(...args))});
describe('Cliente real de la cuenta SmaytaGo',()=>{
 it('guarda el resultado completo del acceso primario y usa después el JWT de sesión',async()=>{
  const {smayta,getSmaytaToken}=require('../src/utils/smayta-api');await smayta.login(' ficticio@example.invalid ','ficticia');expect(getSmaytaToken()).toBe(jwt);await smayta.me();
  const login=global.fetch.mock.calls.find(([url])=>url.endsWith('/auth/customer/emailpass'));
  expect(JSON.parse(login[1].body).email).toBe('ficticio@example.invalid');expect(login[1].headers.authorization).toBeUndefined();
  const enrol=global.fetch.mock.calls.find(([url])=>url.endsWith('/session/enroll'));expect(enrol[1].headers.authorization).toBe('Bearer primaria_ficticia');expect(JSON.parse(enrol[1].body).app_kind).toBe('smaytago');
  const me=global.fetch.mock.calls.find(([url])=>url.includes('/store/customers/me'));expect(me[1].headers.authorization).toBe('Bearer '+jwt);expect(me[1].redirect).toBe('error');expect(me[1].credentials).toBe('omit');
 });
 it('el canje social también conserva el pase de alta sin variables de un flujo anterior',async()=>{const {smayta,getSmaytaToken}=require('../src/utils/smayta-api');await smayta.socialExchange('codigo_ficticio','verificador_ficticio');expect(getSmaytaToken()).toBe(jwt);expect(global.fetch.mock.calls.some(([url])=>url.endsWith('/session/enroll'))).toBe(true)});
 it('restaura la cuenta antigua en el almacén seguro y quita solo su copia de MMKV',async()=>{mockStore.set('legacy._smayta_token','legacy_ficticia');mockStore.set('legacy.driver','conductor_ficticio');const {smayta,getSmaytaToken}=require('../src/utils/smayta-api');await smayta.restore();expect(getSmaytaToken()).toBe('legacy_ficticia');expect(mockStore.has('legacy._smayta_token')).toBe(false);expect(mockStore.get('legacy.driver')).toBe('conductor_ficticio')});
 it('un acceso con contraseña que responde después de salir no vuelve a conectar',async()=>{
  let release,entered;const pendingReply=new Promise(r=>{release=r}),started=new Promise(r=>{entered=r});
  const original=mockFetchHandler;mockFetchHandler=async(url,init)=>{if(url.endsWith('/auth/customer/emailpass')){entered();return pendingReply;}return original(url,init)};
  const {smayta,getSmaytaToken}=require('../src/utils/smayta-api');const signing=smayta.login('ficticio@example.invalid','ficticia');await started;await smayta.logout();release(reply({token:'primaria_ficticia',app_session_enrollment:'ticket'}));await expect(signing).rejects.toThrow('APP_SESSION_CHANGED');expect(getSmaytaToken()).toBeNull();expect(global.fetch.mock.calls.some(([url])=>url.endsWith('/session/enroll'))).toBe(false);
 });
 it('una mutación sin sesión no se transmite como invitado',async()=>{
  const {smayta}=require('../src/utils/smayta-api');await expect(smayta.acceptPrivacy('v_ficticia')).rejects.toMatchObject({status:401});expect(global.fetch.mock.calls.some(([url])=>url.endsWith('/store/privacidad/aceptar'))).toBe(false);
 });
});
