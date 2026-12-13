import { config } from './index';
import { getSelectedCountry, validEndpoint } from './smayta-country-profile';
export function nationalHelpUrl(locale,path='/ayuda'){
 const country=getSelectedCountry(),web=String(config('SMAYTA_WEB_URL',''));
 if(!country||!validEndpoint(country,web,'web',config('SMAYTA_ENTORNO','produccion')==='pruebas'))return null;
 const lang=['es','en','fr','ar'].includes(locale)?locale:config('DEFAULT_LOCALE','en');
 return web.replace(/\/+$/,'')+'/'+lang+path;
}
