#!/usr/bin/env node
// Configuración local de pruebas: nunca lee .env ni copia claves de servicio o de firma.
const fs = require('fs');
const path = require('path');
const profiles = require('../config/paises-pruebas.json');
const root = path.resolve(__dirname, '..');
const marker = '# SmaytaGo: pruebas locales sin credenciales';

function configuration(country, env = process.env) {
    if (!['comun','es','dz'].includes(country)) throw Error('Perfil obligatorio: comun');
    const p = profiles[country === 'comun' ? 'es' : country];
    const national = {};
    for (const [code, profile] of Object.entries(profiles)) for (const [key,value] of Object.entries(profile)) {
        if (!['APP_NAME','APP_IDENTIFIER','APP_LINK_PREFIX'].includes(key)) national[code.toUpperCase()+'_'+key] = value;
    }
    for (const code of ['ES', 'DZ']) {
        const key = env['SMAYTAGO_PREVIEW_' + code + '_PUBLISHABLE_KEY']?.trim() ?? '';
        if (key && !/^pk_[A-Za-z0-9_-]+$/.test(key)) throw Error('Se requiere una clave pública Smayta de pruebas para ' + code);
        national[code + '_FLEETBASE_KEY'] = '';
        national[code + '_SMAYTA_PUBLISHABLE_KEY'] = key;
        national[code + '_SOCKETCLUSTER_PORT'] = '443';
        national[code + '_SOCKETCLUSTER_SECURE'] = 'true';
    }
    return {
        ...p, ...national, SMAYTA_PUBLISHABLE_KEY: national[(country === 'dz' ? 'DZ' : 'ES') + '_SMAYTA_PUBLISHABLE_KEY'], APP_THEME: 'smayta', SMAYTA_ENTORNO: 'pruebas',
        FLEETBASE_HOST: p.FLEETBASE_HOST,
        FLEETBASE_KEY: '', SOCKETCLUSTER_HOST: p.SOCKETCLUSTER_HOST,
        SOCKETCLUSTER_PORT: '443', SOCKETCLUSTER_SECURE: 'true',
        GOOGLE_MAPS_API_KEY: 'preview-placeholder-not-for-runtime-use',
        GOOGLE_CLIENT_ID: '', GOOGLE_IOS_CLIENT_ID: '',
        ANDROID_VERSION_CODE: '1', ANDROID_VERSION_NAME: '2.0.12-preview-comun',
    };
}
function prepare(country, directory = root) {
    const env = configuration(country);
    const file = path.join(directory, '.env.pruebas-' + country);
    const google = path.join(directory, 'android/app/google-services.json');
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').startsWith(marker)) throw Error('Existe un perfil ajeno: usa un sandbox nuevo');
    if (fs.existsSync(google) && JSON.parse(fs.readFileSync(google, 'utf8')).project_info?.project_id !== 'smaytago-pruebas') throw Error('Existe configuración Firebase ajena: usa un sandbox nuevo');
    fs.mkdirSync(path.dirname(google), {recursive: true});
    fs.writeFileSync(file, marker + '\n' + Object.entries(env).map(([k,v]) => k + '=' + v).join('\n') + '\n');
    fs.writeFileSync(google, JSON.stringify({
        project_info: {project_number: '123456789012', project_id: 'smaytago-pruebas', storage_bucket: 'smaytago-pruebas.invalid'},
        client: [{client_info: {mobilesdk_app_id: '1:123456789012:android:0123456789abcdef', android_client_info: {package_name: env.APP_IDENTIFIER + '.pruebas'}}, oauth_client: [], api_key: [{current_key: 'preview-placeholder-not-for-runtime-use'}], services: {appinvite_service: {other_platform_oauth_client: []}}}], configuration_version: '1',
    }, null, 2) + '\n');
    return path.basename(file);
}
module.exports = {configuration, prepare};
if (require.main === module) {
    try { console.log(prepare(process.argv[2])); }
    catch (e) { console.error(e.message); process.exitCode = 1; }
}
