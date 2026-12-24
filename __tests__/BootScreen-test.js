import React from 'react';
import { act, create } from 'react-test-renderer';
import BootSplash from 'react-native-bootsplash';
import BootScreen from '../src/screens/BootScreen';

const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
    useNavigation: () => mockNavigation,
    useFocusEffect: (effect) => require('react').useEffect(effect, []),
}));
jest.mock('react-native-permissions', () => ({
    check: jest.fn(async () => 'granted'),
    PERMISSIONS: { ANDROID: {}, IOS: {} },
    RESULTS: { GRANTED: 'granted' },
}));
jest.mock('react-native-bootsplash', () => ({ __esModule: true, default: { hide: jest.fn() } }));
jest.mock('react-native-linear-gradient', () => ({ LinearGradient: () => null }));
jest.mock('tamagui', () => ({ Image: () => null, Spinner: () => null, XStack: () => null, YStack: () => null }));
jest.mock('../src/utils', () => ({ config: (key, fallback) => fallback, toArray: (v) => [v], isArray: Array.isArray, later: (fn) => fn() }));
jest.mock('../src/contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (key) => key }) }));
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
jest.mock('../src/hooks/use-fleetbase', () => ({ __esModule: true, default: () => ({ hasFleetbaseConfig: () => false }) }));
jest.mock('../src/screens/SetupWarningScreen', () => ({ __esModule: true, default: () => 'aviso' }));

it('sin configuración quita el logotipo y enseña el aviso', async () => {
    let pantalla;
    await act(async () => { pantalla = create(<BootScreen />); });
    expect(pantalla.toJSON()).toBe('aviso');
    expect(BootSplash.hide).toHaveBeenCalled();
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
});
