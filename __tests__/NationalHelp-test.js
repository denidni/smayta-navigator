let mockCountry = 'es';
let mockWeb = 'https://smayta.es';
jest.mock('../src/utils/index',()=>({config:(key,fallback)=>({SMAYTA_WEB_URL:mockWeb,SMAYTA_ENTORNO:'produccion',DEFAULT_LOCALE:'en'}[key]??fallback)}));
jest.mock('../src/utils/smayta-country-profile',()=>({...jest.requireActual('../src/utils/smayta-country-profile'),getSelectedCountry:()=>mockCountry}));
import { nationalHelpUrl } from '../src/utils/national-help';

test('ayuda y formación siguen el país y el idioma elegido',()=>{
    for (const country of ['es','dz']) for (const language of ['es','en','fr','ar']) {
        mockCountry=country;mockWeb='https://smayta.'+country;
        expect(nationalHelpUrl(language)).toBe(mockWeb+'/'+language+'/ayuda');
        expect(nationalHelpUrl(language,'/ayuda/viajes/app-del-conductor')).toBe(mockWeb+'/'+language+'/ayuda/viajes/app-del-conductor');
    }
});
test('no abre ayuda del otro país ni usa ES si falta la web',()=>{
    mockCountry='dz';mockWeb='https://smayta.es';
    expect(nationalHelpUrl('fr')).toBeNull();
    mockWeb='';expect(nationalHelpUrl('fr')).toBeNull();
    mockCountry=null;mockWeb='https://smayta.dz';expect(nationalHelpUrl('fr')).toBeNull();
});
