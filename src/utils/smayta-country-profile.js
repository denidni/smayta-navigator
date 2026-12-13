// Configuración nacional de la app común. Ningún destino se toma del otro país.
const NETWORK_KEYS = ['FLEETBASE_HOST','SOCKETCLUSTER_HOST','SOCKETCLUSTER_PORT','SOCKETCLUSTER_SECURE','SOCKETCLUSTER_PATH','SMAYTA_API_URL','SMAYTA_PUBLISHABLE_KEY','SMAYTA_WEB_URL','SMAYTA_WEB_URL_ES','SMAYTA_WEB_URL_EN','SMAYTA_WEB_URL_FR','SMAYTA_WEB_URL_AR','TERMS_URL','PRIVACY_URL'];
const COUNTRY_KEYS = [...NETWORK_KEYS,'DEFAULT_COUNTRY','DEFAULT_LOCALE','DEFAULT_COORDINATES','SMAYTA_WEB_LANGUAGE'];
const HOSTS = {
 es: {api:['api.smayta.es'],web:['smayta.es','www.smayta.es','es.smayta.es','en.smayta.es','fr.smayta.es','ar.smayta.es'],fleetbase:['api-transporte.smayta.es'],socket:['socket-transporte.smayta.es']},
 dz: {api:['api.smayta.dz'],web:['smayta.dz','www.smayta.dz','es.smayta.dz','en.smayta.dz','fr.smayta.dz','ar.smayta.dz'],fleetbase:['api-transporte.smayta.dz'],socket:['socket-transporte.smayta.dz']},
};
const TEST_HOSTS = {
 es: {api:['api.2-29-220-121.sslip.io'],web:['tienda.2-29-220-121.sslip.io','es.2-29-220-121.sslip.io','en.2-29-220-121.sslip.io','fr.2-29-220-121.sslip.io','ar.2-29-220-121.sslip.io'],fleetbase:['api-transporte.178-104-19-215.sslip.io','api-transporte.2-29-220-121.sslip.io'],socket:['socket-transporte.178-104-19-215.sslip.io','socket-transporte.2-29-220-121.sslip.io']},
 dz: {api:['api.2-31-208-62.sslip.io'],web:['tienda.2-31-208-62.sslip.io','es.2-31-208-62.sslip.io','en.2-31-208-62.sslip.io','fr.2-31-208-62.sslip.io','ar.2-31-208-62.sslip.io'],fleetbase:[],socket:[]},
};
const isCountry = value => value === 'es' || value === 'dz';
const suggestCountry = value => isCountry(String(value).toLowerCase()) ? String(value).toLowerCase() : null;
function createCountrySelection() {
 let current = null, language = null;
 return {current:()=>current, language:()=>language, select:(country,locale)=>{
  if(!isCountry(country)||current&&current!==country)throw Error('Country is fixed until restart');
  current=country; language=locale;
 }};
}
const selection = createCountrySelection();
function profileForCountry(env,country) {
 if(!isCountry(country))throw Error('Unsupported country');
 const prefix=country.toUpperCase()+'_';
 const legacy = String(env.DEFAULT_COUNTRY||'ES').toLowerCase()===country;
 const read = key => env[prefix+key] ?? (legacy ? env[key] : undefined) ?? '';
 const profile = Object.fromEntries(NETWORK_KEYS.map(key=>[key,String(read(key))]));
 profile.DEFAULT_COUNTRY=country.toUpperCase();
 profile.SMAYTA_WEB_LANGUAGE=read('SMAYTA_WEB_LANGUAGE')||(country==='dz'?'fr':'es');
 profile.DEFAULT_LOCALE=selection.current()===country&&selection.language()||read('DEFAULT_LOCALE')||(country==='dz'?'fr':'es');
 profile.DEFAULT_COORDINATES=read('DEFAULT_COORDINATES')||(country==='dz'?'36.753,3.0588':'39.986,-0.0513');
 profile.APP_IDENTIFIER=String(env.APP_IDENTIFIER||'');
 profile.APP_LINK_PREFIX=String(env.APP_LINK_PREFIX||'');
 profile.SMAYTA_ENTORNO=String(env.SMAYTA_ENTORNO||'produccion');
 profile.SOCKETCLUSTER_PORT ||= '443'; profile.SOCKETCLUSTER_SECURE ||= 'true'; profile.SOCKETCLUSTER_PATH ||= '/socketcluster/';
 profile.TERMS_URL ||= profile.SMAYTA_WEB_URL+'/'+country+'/info/condiciones';
 profile.PRIVACY_URL ||= profile.SMAYTA_WEB_URL+'/'+country+(country==='dz'?'/info/donnees-personnelles':'/info/privacidad');
 return profile;
}
function validEndpoint(country,value,kind,testing) {
 const match=/^(https?):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?(\/[^?#]*)?$/i.exec(String(value));
 if(!match)return false;
 const host=match[2].toLowerCase();
 if(testing&&['localhost','127.0.0.1','[::1]','10.0.2.2'].includes(host))return true;
 return match[1]==='https'&&(!match[3]||match[3]==='443')&&(testing?TEST_HOSTS:HOSTS)[country][kind].includes(host);
}
function socketAvailable(profile,country,testing){
 const host=String(profile.SOCKETCLUSTER_HOST||'').toLowerCase();
 const local=testing&&['localhost','127.0.0.1','10.0.2.2'].includes(host);
 return local||((testing?TEST_HOSTS:HOSTS)[country].socket.includes(host)&&String(profile.SOCKETCLUSTER_PORT)==='443'&&String(profile.SOCKETCLUSTER_SECURE)==='true');
}
function profileAvailable(profile){
 const country=String(profile.DEFAULT_COUNTRY).toLowerCase(),testing=profile.SMAYTA_ENTORNO==='pruebas';
 if(!isCountry(country)||!['com.smayta.transporte','com.smayta.transporte.pruebas'].includes(profile.APP_IDENTIFIER)||profile.APP_LINK_PREFIX!=='smaytatransporte')return false;
 if(!validEndpoint(country,profile.SMAYTA_API_URL,'api',testing)||!validEndpoint(country,profile.SMAYTA_WEB_URL,'web',testing))return false;
 if(profile.FLEETBASE_HOST&&!validEndpoint(country,profile.FLEETBASE_HOST,'fleetbase',testing))return false;
 if(profile.SOCKETCLUSTER_HOST&&!socketAvailable(profile,country,testing))return false;
 return true;
}
function driverConnectionAvailable(profile){
 const country=String(profile.DEFAULT_COUNTRY).toLowerCase(),testing=profile.SMAYTA_ENTORNO==='pruebas';
 return profileAvailable(profile)&&Boolean(profile.FLEETBASE_HOST)&&validEndpoint(country,profile.FLEETBASE_HOST,'fleetbase',testing)&&socketAvailable(profile,country,testing);
}
function countryOverride(key,env) {
 if(!COUNTRY_KEYS.includes(key))return {handled:false};
 const country=selection.current();
 if(!country)return {handled:NETWORK_KEYS.includes(key)||key==='DEFAULT_COUNTRY',value:''};
 return {handled:true,value:profileForCountry(env,country)[key]};
}
const storageNamespace = country => country==='es'?'smaytago.es.v1':country==='dz'?'smaytago.dz.v1':'smaytago.unselected.v1';
module.exports={isCountry,suggestCountry,createCountrySelection,getSelectedCountry:selection.current,selectCountry:selection.select,profileForCountry,profileAvailable,driverConnectionAvailable,validEndpoint,countryOverride,storageNamespace};
