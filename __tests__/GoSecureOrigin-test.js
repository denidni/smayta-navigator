const mockVault=new Map();
jest.mock('react-native-get-random-values',()=>({}));
jest.mock('react-native',()=>({Platform:{OS:'android'}}));
jest.mock('react-native-keychain',()=>({
 ACCESSIBLE:{WHEN_UNLOCKED_THIS_DEVICE_ONLY:'solo-dispositivo'},
 getGenericPassword:jest.fn(async({service})=>mockVault.has(service)?{username:'smayta',password:mockVault.get(service)}:false),
 setGenericPassword:jest.fn(async(_user,value,{service})=>{mockVault.set(service,value);return {service}}),
 resetGenericPassword:jest.fn(async({service})=>{mockVault.delete(service);return true}),
 hasGenericPassword:jest.fn(async({service})=>mockVault.has(service))
}));
const {createSecureGoSession}=require('../src/utils/smayta-secure-session');
test('el origen de la sesión es canónico aunque el perfil use mayúsculas y barra final',async()=>{
 const values={DEFAULT_COUNTRY:'ES',SMAYTA_ENTORNO:'pruebas',APP_IDENTIFIER:'com.smayta.transporte.pruebas',SMAYTA_API_URL:'https://API.2-29-220-121.sslip.io/'};
 const session=createSecureGoSession((key,fallback)=>values[key]??fallback,{read:()=>null,remove:()=>{}},async()=>({country:'es',environment:'pruebas',api_origin:'https://api.2-29-220-121.sslip.io',app_kind:'smaytago',session_id:'appses_'+'a'.repeat(64),actor_type:'customer',actor_id:'cus_ficticio',token:'jwt-ficticio-suficientemente-largo',refresh_token:'smayta_rt_ficticia',expires_in:900,refresh_expires_at:new Date(Date.now()+86400000).toISOString()}));
 await session.primary({token:'primaria_ficticia',app_session_enrollment:'ticket'});
 expect(session.peek()).toBe('jwt-ficticio-suficientemente-largo');
 expect([...mockVault.values()].some(value=>value.includes('https://API.'))).toBe(false);
});
