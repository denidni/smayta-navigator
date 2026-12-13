import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import BootSplash from 'react-native-bootsplash';
const mockValues = new Map();
const mockPreferences = {getString:key=>mockValues.get(key),set:(key,value)=>mockValues.set(key,value)};
let mockAppLoads = 0;
jest.mock('react-native-bootsplash',()=>({hide:jest.fn(async()=>undefined)}));
jest.mock('react-native-mmkv',()=>({createMMKV:()=>mockPreferences}));
jest.mock('react-native-localize',()=>({getCountry:()=> 'ES',getLocales:()=>[{languageCode:'en'}]}));
jest.mock('react-native-config',()=>({__esModule:true,default:{APP_IDENTIFIER:'com.smayta.transporte',APP_LINK_PREFIX:'smaytatransporte',ES_FLEETBASE_KEY:'public-es-fixture',DZ_FLEETBASE_KEY:'public-dz-fixture',SMAYTA_ENTORNO:'produccion',ES_SMAYTA_API_URL:'https://api.smayta.es',ES_SMAYTA_WEB_URL:'https://smayta.es',ES_FLEETBASE_HOST:'https://api-transporte.smayta.es',ES_SOCKETCLUSTER_HOST:'socket-transporte.smayta.es',DZ_SMAYTA_API_URL:'https://api.smayta.dz',DZ_SMAYTA_WEB_URL:'https://smayta.dz',DZ_FLEETBASE_HOST:'https://api-transporte.smayta.dz',DZ_SOCKETCLUSTER_HOST:'socket-transporte.smayta.dz'}}));
jest.mock('../CountryEntry',()=>{mockAppLoads++;return {__esModule:true,default:()=>null};});
const App = require('../App').default;
test('no carga clientes ni sesiones hasta confirmar y verificar el país',async()=>{
 let app;
 const oldFetch = global.fetch;
 global.fetch = jest.fn(async()=>({ok:true,json:async()=>({country:'es',currency_code:'eur'})}));
 try {
  await ReactTestRenderer.act(async()=>{app=ReactTestRenderer.create(<App/>);});
  expect(mockAppLoads).toBe(0);expect(global.fetch).not.toHaveBeenCalled();
  expect(BootSplash.hide).toHaveBeenCalledWith({fade:true});
  const radio=()=>app.root.findAll(node=>typeof node.props.onPress==='function').find(node=>node.props.accessibilityRole==='radio'&&node.props['aria-checked']===false);
  await ReactTestRenderer.act(async()=>radio().props.onPress());
  const button=()=>app.root.findAll(node=>typeof node.props.onPress==='function').find(node=>node.props.accessibilityRole==='button');
  await ReactTestRenderer.act(async()=>{await button().props.onPress();});
  expect(mockAppLoads).toBe(0);expect(mockValues.get('country')).toBeUndefined();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.calls[0][1].headers).toEqual({accept:'application/json'});
  global.fetch.mockImplementation(async()=>({ok:true,json:async()=>({country:'dz',currency_code:'dzd'})}));
  await ReactTestRenderer.act(async()=>{await button().props.onPress();await new Promise(setImmediate);});
  expect(mockValues.get('country')).toBe('dz');expect(mockAppLoads).toBe(1);
 } finally {global.fetch=oldFetch;if(app)await ReactTestRenderer.act(async()=>app.unmount());}
});
