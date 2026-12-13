import { config } from './index';
import { getSelectedCountry, validEndpoint } from './smayta-country-profile';
const languages=['es','en','fr','ar'];
export function nationalHelpPage(locale,path='/ayuda'){
 const country=getSelectedCountry();if(!country)return null;
 const requested=languages.includes(locale)?locale:config('DEFAULT_LOCALE','en');
 const localized=String(config('SMAYTA_WEB_URL_'+requested.toUpperCase(),''));
 const web=localized||String(config('SMAYTA_WEB_URL',''));
 if(!validEndpoint(country,web,'web',config('SMAYTA_ENTORNO','produccion')==='pruebas'))return null;
 const language=localized?requested:config('SMAYTA_WEB_LANGUAGE',country==='dz'?'fr':'es');
 if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\'))return null;
 return {url:web.replace(/\/+$/,'')+'/'+country+path,language};
}
export const nationalHelpUrl=(locale,path='/ayuda')=>nationalHelpPage(locale,path)?.url??null;
