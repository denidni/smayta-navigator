import SmaytaAccountScreen from '../../screens/SmaytaAccountScreen';
import SmaytaDriverScreen from '../../screens/SmaytaDriverScreen';
import SmaytaIdentityScreen from '../../screens/SmaytaIdentityScreen';
import SmaytaMessagesScreen from '../../screens/SmaytaMessagesScreen';
import SmaytaWalletScreen from '../../screens/SmaytaWalletScreen';
import SmaytaVehicleScreen from '../../screens/SmaytaVehicleScreen';
import SmaytaCancellationsScreen from '../../screens/SmaytaCancellationsScreen';
import SmaytaTripCancelScreen from '../../screens/SmaytaTripCancelScreen';
import SmaytaTripEndScreen from '../../screens/SmaytaTripEndScreen';
import { translate } from '../../utils/localize';
import { getTheme } from '../../utils';

/**
 * SmaytaGo: la cuenta de Smayta del conductor (alta, documentos,
 * identidad, saldo, revisión del vehículo y mensajes de Smayta). Se puede abrir sin haber entrado como conductor, para
 * darse de alta, y desde «Cuenta» una vez dentro.
 */
const options = (title: string) => () => ({
    headerShown: true,
    title: translate(title),
    headerBackTitle: '',
    headerStyle: { backgroundColor: getTheme('background') },
    headerTintColor: getTheme('textPrimary'),
    contentStyle: { backgroundColor: getTheme('background') },
});

export const SmaytaAccount = { screen: SmaytaAccountScreen, options: options('Smayta.titles.account') };
export const SmaytaDriver = { screen: SmaytaDriverScreen, options: options('Smayta.titles.driver') };
export const SmaytaIdentity = { screen: SmaytaIdentityScreen, options: options('Smayta.titles.identity') };
export const SmaytaWallet = { screen: SmaytaWalletScreen, options: options('Smayta.titles.wallet') };
export const SmaytaMessages = { screen: SmaytaMessagesScreen, options: options('Smayta.titles.messages') };

export const SmaytaVehicle = { screen: SmaytaVehicleScreen, options: options('Smayta.titles.vehicle') };

export const SmaytaCancellations = { screen: SmaytaCancellationsScreen, options: options('Smayta.titles.cancellations') };

/** Van dentro de «Viajes» (DriverNavigator): al terminar o cancelar se vuelve a la lista. */
export const SmaytaTripCancel = { screen: SmaytaTripCancelScreen, options: options('Smayta.titles.tripCancel') };
export const SmaytaTripEnd = { screen: SmaytaTripEndScreen, options: () => ({ ...options('Smayta.titles.tripEnd')(), headerBackVisible: false, gestureEnabled: false }) };

export default { SmaytaAccount, SmaytaDriver, SmaytaIdentity, SmaytaWallet, SmaytaMessages, SmaytaVehicle, SmaytaCancellations };
