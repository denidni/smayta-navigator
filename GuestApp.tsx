import React from 'react';
import { createStaticNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { TamaguiProvider, Theme } from 'tamagui';
import { Toasts } from '@backpackapp-io/react-native-toast';
import { PortalProvider, PortalHost } from '@gorhom/portal';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { ThemeProvider, useThemeContext } from './src/contexts/ThemeContext';
import { ConfigProvider } from './src/contexts/ConfigContext';
import { LanguageProvider } from './src/contexts/LanguageContext';
import { GuestAuthProvider } from './src/contexts/GuestAuthContext';
import { Login, PhoneLogin, PhoneLoginVerify } from './src/navigation/stacks/AuthStack';
import SmaytaStack from './src/navigation/stacks/SmaytaStack';
import themeConfig from './tamagui.config';

const Stack=createNativeStackNavigator({initialRouteName:'Login',screens:{Login,PhoneLogin,PhoneLoginVerify,...SmaytaStack}});
const Navigation=createStaticNavigation(Stack);
function Content(){
    const {appTheme}=useThemeContext();
    return <TamaguiProvider config={themeConfig} theme={appTheme}><Theme name={appTheme}><GestureHandlerRootView style={{flex:1}}><SafeAreaProvider><BottomSheetModalProvider><ConfigProvider><LanguageProvider><GuestAuthProvider><Navigation/><Toasts extraInsets={{bottom:80}}/><PortalHost name="MainPortal"/><PortalHost name="BottomSheetPanelPortal"/></GuestAuthProvider></LanguageProvider></ConfigProvider></BottomSheetModalProvider></SafeAreaProvider></GestureHandlerRootView></Theme></TamaguiProvider>;
}
/** Alta, documentos, identidad, saldo y acceso por código, sin cliente de organización. */
export default function GuestApp(){return <PortalProvider><ThemeProvider><Content/></ThemeProvider></PortalProvider>;}
