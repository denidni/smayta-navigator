const fs=require('node:fs'),path=require('node:path');

function forbiddenClientEnv(text){
    const forbidden=[];
    for(const line of text.split(/\r?\n/)){
        const match=/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);if(!match)continue;
        const name=match[1],raw=match[2].replace(/\s+#.*$/,'').trim();
        const value=raw.replace(/^(['"])([\s\S]*)\1$/,'$2').trim();
        if(!value||value.startsWith('#'))continue;
        if(/(?:^|_)FLEETBASE_.*(?:KEY|TOKEN|SECRET)$/i.test(name)||/(?:^|_)(?:PASSWORD|PRIVATE_KEY|JWT_SECRET|COOKIE_SECRET|CLIENT_SECRET)$/i.test(name))forbidden.push(name);
    }
    return [...new Set(forbidden)];
}
function verifyClientEnvironment(file,root){
    const resolved=path.resolve(file),base=path.resolve(root)+path.sep;
    if(!resolved.toLowerCase().startsWith(base.toLowerCase()))throw Error('El fichero de entorno debe pertenecer al proyecto');
    if(!fs.existsSync(resolved))return;
    if(!fs.realpathSync(resolved).toLowerCase().startsWith(base.toLowerCase()))throw Error('El fichero de entorno debe pertenecer al proyecto');
    const fields=forbiddenClientEnv(fs.readFileSync(resolved,'utf8'));
    if(fields.length)throw Error('La app no admite credenciales de servidor en estas variables: '+fields.join(', '));
}
module.exports={forbiddenClientEnv,verifyClientEnvironment};
if(require.main===module){try{const root=path.resolve(__dirname,'..');verifyClientEnvironment(path.resolve(root,process.env.ENVFILE||'.env'),root);console.log('Entorno de cliente sin credenciales de organización');}catch(error){console.error(error.message);process.exitCode=1;}}
