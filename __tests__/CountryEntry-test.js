jest.mock('../src/utils/smayta-api',()=>({smayta:{resume:jest.fn(async()=>{})}}));
import React from 'react';
import Renderer from 'react-test-renderer';
const mockValues=new Map();let mockDriverLoads=0;let mockGuestLoads=0;
jest.mock('../src/utils/tracking-session',()=>({resetTracking:()=>Promise.resolve()}));
jest.mock('../src/hooks/use-storage',()=>({__esModule:true,default:key=>[mockValues.get(key)],prepareSecureStorage:()=>Promise.resolve(),useSecureStorageReady:()=>true}));
jest.mock('../src/utils',()=>({config:(key,fallback)=>({DEFAULT_COUNTRY:'ES',APP_IDENTIFIER:'com.smayta.transporte',APP_LINK_PREFIX:'smaytatransporte',SMAYTA_ENTORNO:'produccion',SMAYTA_API_URL:'https://api.smayta.es',SMAYTA_WEB_URL:'https://smayta.es',FLEETBASE_HOST:'https://api-transporte.smayta.es',SOCKETCLUSTER_HOST:'socket-transporte.smayta.es',SOCKETCLUSTER_PORT:'443',SOCKETCLUSTER_SECURE:'true'})[key]??fallback}));
jest.mock('../CountryApp',()=>{mockDriverLoads++;return {__esModule:true,default:()=>null};});
jest.mock('../GuestApp',()=>{mockGuestLoads++;return {__esModule:true,default:()=>null};});
const Entry=require('../CountryEntry').default;
const {driverIssuer}=require('../src/utils/driver-session');const {config}=require('../src/utils');
test('no monta los proveedores del conductor hasta tener una sesión personal de la instalación elegida',async()=>{
 let app;try{
 await Renderer.act(async()=>{app=Renderer.create(<Entry/>);await new Promise(setImmediate);});
 expect(mockGuestLoads).toBe(1);expect(mockDriverLoads).toBe(0);
 const token='42|0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
 mockValues.set('_driver_token',token);mockValues.set('driver',{id:'driver_fixture',token});mockValues.set('driver_session_issuer',{...driverIssuer(config),country:'dz'});
 await Renderer.act(async()=>{app.update(<Entry/>);await new Promise(setImmediate);});expect(mockDriverLoads).toBe(0);
 mockValues.set('driver_session_issuer',driverIssuer(config));
 await Renderer.act(async()=>{app.update(<Entry/>);await new Promise(setImmediate);});expect(mockDriverLoads).toBe(1);
 }finally{if(app)await Renderer.act(async()=>app.unmount());mockValues.clear();}
});
