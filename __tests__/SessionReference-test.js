const {managedSessionId}=require('../src/utils/session-reference');
const sid='appses_'+'a'.repeat(64);
const jwt=value=>'header.'+Buffer.from(JSON.stringify(value)).toString('base64url')+'.signature';
describe('Referencia de sesión sin APIs de navegador',()=>{
 it('lee la referencia aunque el resto del JWT contenga nombres árabes o franceses',()=>{expect(managedSessionId(jwt({app_metadata:{smayta_app_session:sid},name:'حليم · Élodie'}))).toBe(sid)});
 it.each([null,'x','h.a.s','h.??.s','h._w.s','h.e30.s','h.'+'a'.repeat(16000)+'.s'])('rechaza entradas inválidas o sin referencia: %s',value=>{expect(managedSessionId(value)).toBeNull()});
 it('no confunde referencias de formato ajeno ni propiedades de otro nivel',()=>{expect(managedSessionId(jwt({smayta_app_session:sid}))).toBeNull();expect(managedSessionId(jwt({app_metadata:{smayta_app_session:'otra'}}))).toBeNull()});
});
