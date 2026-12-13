const {profileForCountry,profileAvailable,driverConnectionAvailable,createCountrySelection,storageNamespace}=require('../src/utils/smayta-country-profile');
const env={APP_IDENTIFIER:'com.smayta.transporte',APP_LINK_PREFIX:'smaytatransporte',ES_FLEETBASE_KEY:'public-es-fixture',DZ_FLEETBASE_KEY:'public-dz-fixture',SMAYTA_ENTORNO:'produccion',ES_SMAYTA_API_URL:'https://api.smayta.es',ES_SMAYTA_WEB_URL:'https://smayta.es',ES_FLEETBASE_HOST:'https://api-transporte.smayta.es',ES_SOCKETCLUSTER_HOST:'socket-transporte.smayta.es',DZ_SMAYTA_API_URL:'https://api.smayta.dz',DZ_SMAYTA_WEB_URL:'https://smayta.dz',DZ_FLEETBASE_HOST:'https://api-transporte.smayta.dz',DZ_SOCKETCLUSTER_HOST:'socket-transporte.smayta.dz'};
describe('SmaytaGo común con conexiones nacionales',()=>{
 it('conserva una identidad y exige destinos del país elegido',()=>{
  expect(profileAvailable(profileForCountry(env,'es'))).toBe(true);
  expect(profileAvailable(profileForCountry(env,'dz'))).toBe(true);
  expect(profileAvailable({...profileForCountry(env,'dz'),FLEETBASE_HOST:env.ES_FLEETBASE_HOST})).toBe(false);
  expect(profileAvailable({...profileForCountry(env,'dz'),SOCKETCLUSTER_HOST:env.ES_SOCKETCLUSTER_HOST})).toBe(false);
 });
 it('DZ de pruebas no hereda Fleetbase ES cuando todavía no tiene el suyo',()=>{
  const p=profileForCountry({APP_IDENTIFIER:'com.smayta.transporte',APP_LINK_PREFIX:'smaytatransporte',SMAYTA_ENTORNO:'pruebas',DEFAULT_COUNTRY:'ES',FLEETBASE_HOST:'https://api-transporte.178-104-19-215.sslip.io',DZ_SMAYTA_API_URL:'https://api.2-31-208-62.sslip.io',DZ_SMAYTA_WEB_URL:'https://tienda.2-31-208-62.sslip.io'},'dz');
  expect(p.FLEETBASE_HOST).toBe(''); expect(profileAvailable(p)).toBe(true);expect(driverConnectionAvailable(p)).toBe(false);
 });
 it('separa la sesión y no cambia el país por una segunda selección en marcha',()=>{
  expect(storageNamespace('dz')).not.toBe(storageNamespace('es'));
  expect(storageNamespace(null)).not.toBe(storageNamespace('es'));
  const choice=createCountrySelection();choice.select('dz','fr');
  expect(()=>choice.select('es','es')).toThrow();expect(choice.current()).toBe('dz');
 });
});

it('permite alta nacional sin clave de organización y exige conexiones propias antes de entrar como conductor',()=>{
 const profile=profileForCountry(env,'es');
 expect(profileAvailable(profile)).toBe(true);expect(driverConnectionAvailable(profile)).toBe(true);
 const withoutFleetbase={...profile,FLEETBASE_HOST:'',SOCKETCLUSTER_HOST:''};
 expect(profileAvailable(withoutFleetbase)).toBe(true);expect(driverConnectionAvailable(withoutFleetbase)).toBe(false);
});
