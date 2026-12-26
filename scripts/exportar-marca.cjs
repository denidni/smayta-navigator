#!/usr/bin/env node
// Exporta los SVG de marca; conserva los iconos monocromos de notificación.
const fs = require('fs/promises');
const path = require('path');
const {execFileSync} = require('child_process');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
async function main() {
    const exports = require('../assets/brand/exportaciones.json');
    for (const x of exports) {
        let image = sharp(path.join(root,x.source));
        if(x.white) image=image.flatten({background:'#ffffff'});
        await image.png().toFile(path.join(root,x.target));
    }
    execFileSync(process.execPath,[path.join(__dirname,'fix-android-app-icons.js'),'--skip-notification-icons'],{cwd:root,stdio:'inherit'});
    // Arranque: el logo invertido a 176 de ancho; en Android, dentro del lienzo de 288 del icono del sistema.
    const arranque = path.join(root,'assets/marca/arranque-logo-invertido-F2930D.png');
    const margen = (1152-704)/2;
    const android = path.join(root,'assets/marca/arranque-android.png');
    await sharp(await sharp(arranque).resize(704,704).png().toBuffer()).extend({top:margen,bottom:margen,left:margen,right:margen,background:'#00000000'}).png().toFile(android);
    execFileSync(process.execPath,[path.join(__dirname,'fix-android-launch-screen.js'),'--input',android],{cwd:root,stdio:'inherit'});
    const sets = ['ios/NavigatorApp/Images.xcassets/AppIcon.appiconset'];
    for(const dir of sets) {
        const info=JSON.parse(await fs.readFile(path.join(root,dir,'Contents.json'),'utf8'));
        for(const x of info.images) {
            if(!x.filename) continue;
            if(path.basename(x.filename)!==x.filename) throw Error('Nombre de icono no válido');
            const size=Math.round(parseFloat(x.size)*parseFloat(x.scale));
            await sharp(path.join(root,'assets/app-icon.png')).resize(size,size).flatten({background:'#ffffff'}).png().toFile(path.join(root,dir,x.filename));
        }
    }
    const bootDir = 'ios/NavigatorApp/Images.xcassets/BootSplashLogo.imageset';
    const boot = JSON.parse(await fs.readFile(path.join(root,bootDir,'Contents.json'),'utf8'));
    for (const x of boot.images) {
        if (!x.filename) continue;
        if (path.basename(x.filename)!==x.filename) throw Error('Nombre de splash no válido');
        const target = path.join(root,bootDir,x.filename);
        const size = 176 * parseFloat(x.scale);
        await sharp(arranque).resize(size,size).png().toFile(target);
    }
    console.log('Marca SmaytaGo exportada en #C0571A.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
