const {forbiddenClientEnv}=require('../scripts/verificar-entorno-app.cjs');
test('impide incluir claves Fleetbase de cualquier país en el binario',()=>{
 for(const name of ['FLEETBASE_KEY','ES_FLEETBASE_KEY','DZ_FLEETBASE_API_KEY','FLEETBASE_PUBLIC_KEY','FLEETBASE_DRIVER_TOKEN']){
  expect(forbiddenClientEnv(name+'=fictional_server_value')).toEqual([name]);
  expect(forbiddenClientEnv(name+'=""')).toEqual([]);
 }
});
test('admite configuración pública y no devuelve los valores de credenciales',()=>{
 expect(forbiddenClientEnv('SMAYTA_PUBLISHABLE_KEY=pk_fixture\nFLEETBASE_HOST=https://api-transporte.smayta.es\nGOOGLE_MAPS_API_KEY=restricted_client_fixture')).toEqual([]);
 expect(forbiddenClientEnv('JWT_SECRET=never_print_this')).toEqual(['JWT_SECRET']);
 expect(JSON.stringify(forbiddenClientEnv('FLEETBASE_KEY=never_print_this'))).not.toContain('never_print_this');
});
test('los textos nuevos existen en los cuatro idiomas',()=>{
 const dictionaries=['es','en','fr','ar'].map(lang=>require('../translations/'+lang+'.json').GoAccess);
 for(const dictionary of dictionaries)for(const key of ['phoneTitle','codeInstructions','unavailable','invalidCode','waitBeforeRetry','requestFailed','countryES','countryDZ'])expect(typeof dictionary[key]).toBe('string');
});
