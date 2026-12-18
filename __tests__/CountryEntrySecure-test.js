// SmaytaGo: CountryEntry espera al almacén cifrado antes de leer la sesión y,
// sin conductor, deja el GPS sin token ni posiciones.
jest.mock('../src/utils/smayta-api',()=>({smayta:{resume:jest.fn(async()=>{})}}));
import React from 'react';
import Renderer from 'react-test-renderer';
const mockValues=new Map();let mockReady=false;const mockReset=jest.fn();
jest.mock('../src/hooks/use-storage',()=>({__esModule:true,default:key=>[mockValues.get(key)],prepareSecureStorage:()=>Promise.resolve(),useSecureStorageReady:()=>mockReady}));
jest.mock('../src/utils/tracking-session',()=>({resetTracking:()=>mockReset()}));
jest.mock('../src/utils',()=>({config:(key,fallback)=>({DEFAULT_COUNTRY:'ES',APP_IDENTIFIER:'com.smayta.transporte',APP_LINK_PREFIX:'smaytatransporte',SMAYTA_ENTORNO:'produccion',SMAYTA_API_URL:'https://api.smayta.es',SMAYTA_WEB_URL:'https://smayta.es',FLEETBASE_HOST:'https://api-transporte.smayta.es',SOCKETCLUSTER_HOST:'socket-transporte.smayta.es',SOCKETCLUSTER_PORT:'443',SOCKETCLUSTER_SECURE:'true'})[key]??fallback}));
jest.mock('../CountryApp',()=>({__esModule:true,default:()=>'driver-app'}));
jest.mock('../GuestApp',()=>({__esModule:true,default:()=>'guest-app'}));
jest.mock('../src/components/SmaytaSessionLifecycle',()=>({__esModule:true,default:()=>null}));
const Entry=require('../CountryEntry').default;
const {driverIssuer}=require('../src/utils/driver-session');const {config}=require('../src/utils');
const render=async()=>{let app;await Renderer.act(async()=>{app=Renderer.create(<Entry/>);await new Promise(setImmediate);});return app;};

afterEach(()=>{mockValues.clear();mockReset.mockClear();mockReady=false;});

test('waits for the encrypted store before deciding anything',async()=>{
 const app=await render();
 expect(JSON.stringify(app.toJSON())).not.toContain('guest-app');
 expect(mockReset).not.toHaveBeenCalled();
 await Renderer.act(async()=>app.unmount());
});

test('without a driver session the tracking copy of the token and the queue are wiped',async()=>{
 mockReady=true;
 const app=await render();
 expect(mockReset).toHaveBeenCalledTimes(1);
 await Renderer.act(async()=>app.unmount());
});

test('with a driver session of this installation tracking is left alone',async()=>{
 mockReady=true;
 const token='42|0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
 mockValues.set('_driver_token',token);mockValues.set('driver',{id:'driver_fixture',token});mockValues.set('driver_session_issuer',driverIssuer(config));
 const app=await render();
 expect(mockReset).not.toHaveBeenCalled();
 await Renderer.act(async()=>app.unmount());
});
