import SmaytaAccountScreen from '../../screens/SmaytaAccountScreen';
import SmaytaDriverScreen from '../../screens/SmaytaDriverScreen';
import SmaytaIdentityScreen from '../../screens/SmaytaIdentityScreen';
import SmaytaInvoicesScreen from '../../screens/SmaytaInvoicesScreen';
import SmaytaMessagesScreen from '../../screens/SmaytaMessagesScreen';
import SmaytaWalletScreen from '../../screens/SmaytaWalletScreen';
import SmaytaVehicleScreen from '../../screens/SmaytaVehicleScreen';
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
export const SmaytaInvoices = { screen: SmaytaInvoicesScreen, options: options('Smayta.titles.invoices') };
export const SmaytaMessages = { screen: SmaytaMessagesScreen, options: options('Smayta.titles.messages') };

export const SmaytaVehicle = { screen: SmaytaVehicleScreen, options: options('Smayta.titles.vehicle') };

export default { SmaytaAccount, SmaytaDriver, SmaytaIdentity, SmaytaWallet, SmaytaInvoices, SmaytaMessages, SmaytaVehicle };
