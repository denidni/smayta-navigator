const {configuration} = require('../scripts/configurar-pruebas.cjs');
const fs = require('fs');
const path = require('path');

describe('Compilaciones nacionales de pruebas', () => {
    it('mantiene país, destinos, identificador y esquema coherentes y separados', () => {
        const es = configuration('es'), dz = configuration('dz');
        expect(es.DEFAULT_COUNTRY).toBe('ES'); expect(dz.DEFAULT_COUNTRY).toBe('DZ');
        expect(es.APP_IDENTIFIER).toBe('com.smayta.transporte'); expect(dz.APP_IDENTIFIER).toBe('com.smayta.transporte.dz');
        expect(es.APP_LINK_PREFIX).toBe('smaytatransporte'); expect(dz.APP_LINK_PREFIX).toBe('smaytatransporte-dz');
        expect(es.SMAYTA_API_URL).not.toBe(dz.SMAYTA_API_URL);
        // Cada país habla solo con su propio SmaytaGo de pruebas, nunca con producción.
        expect(es.FLEETBASE_HOST).toBe('https://api-transporte.178-104-19-215.sslip.io');
        expect(es.SOCKETCLUSTER_HOST).toBe('socket-transporte.178-104-19-215.sslip.io');
        expect(dz.FLEETBASE_HOST).toBe('https://api-transporte-test-dz.178-104-19-215.sslip.io');
        expect(dz.SOCKETCLUSTER_HOST).toBe('socket-transporte-test-dz.178-104-19-215.sslip.io');
        expect(JSON.stringify([es, dz])).not.toMatch(/smayta\.(dz|es|com)/);
        expect(es.PRIVACY_URL).toContain('/es/info/privacidad'); expect(dz.PRIVACY_URL).toContain('/dz/info/donnees-personnelles');
        expect(es.TERMS_URL).toContain('/es/info/condiciones'); expect(dz.TERMS_URL).toContain('/dz/info/mentions-legales');
        for (const p of [es,dz]) {
            expect(p.FLEETBASE_KEY).toBe('');
            expect(Object.keys(p).some(k => /UPLOAD|PASSWORD|SECRET/.test(k))).toBe(false);
            expect(p.SMAYTA_ENTORNO).toBe('pruebas');
        }
        expect(() => configuration('otro')).toThrow();
    });
    it('aplica el identificador de entorno en Android e iOS y separa preview de release', () => {
        const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
        const android = read('android/app/build.gradle');
        expect(android).toContain('applicationId project.env.get("APP_IDENTIFIER")');
        expect(android).toMatch(/preview\s*\{[\s\S]*?signingConfig signingConfigs.debug[\s\S]*?applicationIdSuffix ".pruebas"/);
        expect(android).toContain('Android release signing requires');
        const ios = read('ios/NavigatorApp.xcodeproj/project.pbxproj');
        expect((ios.match(/PRODUCT_BUNDLE_IDENTIFIER = "\$\(APP_IDENTIFIER\)";/g) || []).length).toBe(2);
        expect(read('ios/Config.xcconfig')).toContain('tmp.xcconfig');
        expect(read('ios/NavigatorApp.xcodeproj/xcshareddata/xcschemes/NavigatorApp.xcscheme')).toContain('BuildXCConfig.rb');
    });
});


describe('Generación sin credenciales', () => {
    const os = require('os');
    const {prepare} = require('../scripts/configurar-pruebas.cjs');
    let directory;
    beforeEach(() => { directory=fs.mkdtempSync(path.join(os.tmpdir(),'smaytago-perfil-')); });
    afterEach(() => { fs.rmSync(directory,{recursive:true,force:true}); });
    it.each(['es','dz'])('genera %s sin heredar secretos del proceso', country => {
        const previous=process.env.FLEETBASE_KEY;
        process.env.FLEETBASE_KEY='test-secret-must-not-be-copied';
        try {
            expect(prepare(country,directory)).toBe('.env.pruebas-'+country);
            const env=fs.readFileSync(path.join(directory,'.env.pruebas-'+country),'utf8');
            expect(env).not.toContain('test-secret-must-not-be-copied');
            expect(env).toContain('FLEETBASE_KEY=\n');
            const google=JSON.parse(fs.readFileSync(path.join(directory,'android/app/google-services.json'),'utf8'));
            expect(google.project_info.project_id).toBe('smaytago-pruebas');
            expect(google.client[0].client_info.android_client_info.package_name).toBe(configuration(country).APP_IDENTIFIER+'.pruebas');
            expect(() => prepare(country,directory)).not.toThrow();
        } finally { if(previous===undefined)delete process.env.FLEETBASE_KEY;else process.env.FLEETBASE_KEY=previous; }
    });
    it('no sobrescribe perfiles ni Firebase ajenos', () => {
        const env=path.join(directory,'.env.pruebas-es');
        fs.writeFileSync(env,'perfil externo');
        expect(() => prepare('es',directory)).toThrow('perfil ajeno');
        expect(fs.readFileSync(env,'utf8')).toBe('perfil externo');
        fs.unlinkSync(env);
        const google=path.join(directory,'android/app/google-services.json');
        fs.mkdirSync(path.dirname(google),{recursive:true});
        fs.writeFileSync(google,JSON.stringify({project_info:{project_id:'ajeno'}}));
        expect(() => prepare('es',directory)).toThrow('Firebase ajena');
        expect(fs.existsSync(env)).toBe(false);
        expect(JSON.parse(fs.readFileSync(google,'utf8')).project_info.project_id).toBe('ajeno');
    });
});
