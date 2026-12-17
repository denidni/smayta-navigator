let mockCountry = 'es';
let mockWeb = 'https://smayta.es';
let mockLocalizedWeb='';
jest.mock('../src/utils/index',()=>({config:(key,fallback)=>({SMAYTA_WEB_URL:mockWeb,SMAYTA_ENTORNO:'produccion',DEFAULT_LOCALE:'en',SMAYTA_WEB_URL_FR:mockLocalizedWeb}[key]??fallback)}));
jest.mock('../src/utils/smayta-country-profile',()=>({...jest.requireActual('../src/utils/smayta-country-profile'),getSelectedCountry:()=>mockCountry}));
import { nationalHelpPage, nationalHelpUrl } from '../src/utils/national-help';

test('ayuda y formación siguen el país y el idioma elegido',()=>{
    for (const country of ['es','dz']) for (const language of ['es','en','fr','ar']) {
        mockCountry=country;mockWeb='https://smayta.'+country;
        expect(nationalHelpUrl(language)).toBe(mockWeb+'/'+country+'/ayuda');
        expect(nationalHelpUrl(language,'/ayuda/viajes/app-del-conductor')).toBe(mockWeb+'/'+country+'/ayuda/viajes/app-del-conductor');
    }
});
test('no abre ayuda del otro país ni usa ES si falta la web',()=>{
    mockCountry='dz';mockWeb='https://smayta.es';
    expect(nationalHelpUrl('fr')).toBeNull();
    mockWeb='';expect(nationalHelpUrl('fr')).toBeNull();
    mockCountry=null;mockWeb='https://smayta.dz';expect(nationalHelpUrl('fr')).toBeNull();
});

test('una web francesa de ES conserva ES en la ruta y nunca apunta a DZ',()=>{
 mockCountry='es';mockWeb='https://smayta.es';mockLocalizedWeb='https://fr.smayta.es';
 expect(nationalHelpPage('fr')).toEqual({url:'https://fr.smayta.es/es/ayuda',language:'fr'});
 mockLocalizedWeb='https://fr.smayta.dz';expect(nationalHelpUrl('fr')).toBeNull();
 mockLocalizedWeb='';expect(nationalHelpPage('fr')).toEqual({url:'https://smayta.es/es/ayuda',language:'es'});
});
