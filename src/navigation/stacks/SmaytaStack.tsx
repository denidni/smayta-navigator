import SmaytaAccountScreen from '../../screens/SmaytaAccountScreen';
import SmaytaDriverScreen from '../../screens/SmaytaDriverScreen';
import SmaytaIdentityScreen from '../../screens/SmaytaIdentityScreen';
import SmaytaIncomeScreen from '../../screens/SmaytaIncomeScreen';
import SmaytaReceiptScreen from '../../screens/SmaytaReceiptScreen';
import SmaytaSafetyScreen from '../../screens/SmaytaSafetyScreen';
import SmaytaContactsScreen from '../../screens/SmaytaContactsScreen';
import SmaytaHelpScreen from '../../screens/SmaytaHelpScreen';
import SmaytaAlertsScreen from '../../screens/SmaytaAlertsScreen';
import SmaytaPermissionsScreen from '../../screens/SmaytaPermissionsScreen';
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
export const SmaytaIncome = { screen: SmaytaIncomeScreen, options: options('Smayta.titles.income') };
export const SmaytaReceipt = { screen: SmaytaReceiptScreen, options: options('Smayta.titles.receipt') };
export const SmaytaMessages = { screen: SmaytaMessagesScreen, options: options('Smayta.titles.messages') };

export const SmaytaVehicle = { screen: SmaytaVehicleScreen, options: options('Smayta.titles.vehicle') };

export const SmaytaSafety = { screen: SmaytaSafetyScreen, options: options('Smayta.titles.safety') };
export const SmaytaContacts = { screen: SmaytaContactsScreen, options: options('Smayta.titles.contacts') };
export const SmaytaHelp = { screen: SmaytaHelpScreen, options: options('Smayta.titles.help') };
export const SmaytaAlerts = { screen: SmaytaAlertsScreen, options: options('Smayta.titles.alerts') };
export const SmaytaPermissions = { screen: SmaytaPermissionsScreen, options: options('Smayta.titles.permissions') };

export default {
    SmaytaAccount,
    SmaytaDriver,
    SmaytaIdentity,
    SmaytaWallet,
    SmaytaIncome,
    SmaytaReceipt,
    SmaytaMessages,
    SmaytaVehicle,
    SmaytaSafety,
    SmaytaContacts,
    SmaytaHelp,
    SmaytaAlerts,
    SmaytaPermissions,
};
