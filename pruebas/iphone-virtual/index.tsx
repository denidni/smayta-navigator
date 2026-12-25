// TEMPORAL: solo para el iPhone simulado de GitHub (.github/workflows/iphone-virtual.yml).
// Enseña la oferta de verdad (`OfferAlert`) con viajes de ejemplo, sin servidor ni conductor.
// Sin «-escena» abre la app normal.
import 'react-native-get-random-values';
import 'react-native-gesture-handler';
import { AppRegistry, Settings } from 'react-native';
import { name as appName } from './app.json';
import { setString } from './src/hooks/use-storage';

const scene: string | undefined = Settings.get('escena');
const has = (flag: string) => (scene ?? '').split('-').includes(flag);
const locale = ['en', 'fr', 'ar'].find(has) ?? 'es';
const scheme = has('oscuro') ? 'dark' : 'light';

if (scene) {
    // Antes de cargar la app: el idioma y el tema se leen al arrancar.
    setString('_locale', locale);
    setString('user_color_scheme', scheme);
    setString('app_theme', `${scheme}Smayta`);
}

AppRegistry.registerComponent(appName, () => (scene ? require('./escenas').default : require('./App').default));
