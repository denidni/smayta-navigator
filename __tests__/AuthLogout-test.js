// SmaytaGo: salir del conductor borra su token y su ficha pero deja la cuenta
// Smayta (cierres independientes, prueba de Codex en el PR 27). «Cerrar todas
// las sesiones en este móvil» cierra también la cuenta Smayta.
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const mockStore = new Map();
const mockClearSmaytaToken = jest.fn();

jest.mock('react-native-event-listeners', () => ({ EventRegister: { emit: jest.fn() } }));
jest.mock('@fleetbase/sdk', () => ({
    Driver: class Driver {
        constructor(attrs) {
            Object.assign(this, attrs);
            this.id = attrs?.id;
        }
        serialize() {
            return { id: this.id, token: this.token };
        }
    },
}));
jest.mock('../src/utils', () => ({
    later: (fn) => fn(),
    isArray: Array.isArray,
    navigatorConfig: (_k, d) => d,
}));
const mockFleetbase = { fleetbase: {}, adapter: {} };
jest.mock('../src/hooks/use-fleetbase', () => () => mockFleetbase);
jest.mock('../src/contexts/LanguageContext', () => ({ useLanguage: () => ({ setLocale: jest.fn() }) }));
jest.mock('../src/contexts/NotificationContext', () => ({ useNotification: () => ({ deviceToken: null }) }));
jest.mock('../src/utils/smayta-api', () => ({ smayta: { logout: () => mockClearSmaytaToken() } }));
jest.mock('../src/hooks/use-storage', () => {
    const React = require('react');
    const useStorage = (key, initial) => {
        const [value, setValue] = React.useState(mockStore.has(key) ? mockStore.get(key) : initial);
        const set = React.useCallback((v) => {
            const before = mockStore.get(key);
            if (v === null || v === undefined) mockStore.delete(key);
            else mockStore.set(key, v);
            if (JSON.stringify(before) !== JSON.stringify(v ?? undefined)) setValue(v ?? undefined);
        }, []);
        return [value, set];
    };
    return {
        __esModule: true,
        default: useStorage,
        getString: (k) => mockStore.get(k),
        storage: { removeItem: (k) => mockStore.delete(k) },
    };
});

const { AuthProvider, useAuth } = require('../src/contexts/AuthContext');

let auth;
const Probe = () => {
    auth = useAuth();
    return null;
};

const signedIn = async () => {
    mockStore.clear();
    mockStore.set('driver', { id: 'd1', token: 'tok' });
    mockStore.set('_driver_token', 'tok');
    mockStore.set('organizations', []);
    let renderer;
    await ReactTestRenderer.act(async () => {
        renderer = ReactTestRenderer.create(
            <AuthProvider>
                <Probe />
            </AuthProvider>
        );
    });
    expect(auth.isAuthenticated).toBe(true);
    return renderer;
};

beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockClearSmaytaToken.mockClear();
});

test('driver logout clears the driver session and keeps the Smayta account', async () => {
    await signedIn();
    await ReactTestRenderer.act(async () => auth.logout());
    expect(mockStore.has('_driver_token')).toBe(false);
    expect(mockStore.has('driver')).toBe(false);
    expect(mockClearSmaytaToken).not.toHaveBeenCalled();
    expect(auth.isAuthenticated).toBe(false);
});

test('signing out of all sessions also closes the Smayta account', async () => {
    await signedIn();
    await ReactTestRenderer.act(async () => {
        auth.logout({ allSessions: true });
        await new Promise(setImmediate);
    });
    expect(mockStore.has('_driver_token')).toBe(false);
    expect(mockClearSmaytaToken).toHaveBeenCalledTimes(1);
    expect(auth.isAuthenticated).toBe(false);
});
