import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { AppState } from 'react-native';
import { AuthProvider, useAuth } from '../src/contexts/AuthContext';

let mockServer;
const mockFind = jest.fn();
const mockAdapter = { post: jest.fn() };
const mockFleetbase = { drivers: { findRecord: mockFind } };

jest.mock('@fleetbase/sdk', () => ({
    Driver: class Driver {
        constructor(attributes) {
            this.attributes = { ...(attributes.attributes ?? attributes) };
        }
        get id() {
            return this.attributes.id;
        }
        get token() {
            return this.attributes.token;
        }
        get isOnline() {
            return this.attributes.online === true;
        }
        getAttribute(key) {
            return this.attributes[key];
        }
        setAttribute(key, value) {
            this.attributes[key] = value;
        }
        serialize() {
            return { ...this.attributes };
        }
        listOrganizations() {
            return Promise.resolve([]);
        }
    },
}));
jest.mock('react-native-event-listeners', () => ({ EventRegister: { emit: jest.fn() } }));
jest.mock('../src/utils', () => ({ later: (run) => run(), isArray: Array.isArray, navigatorConfig: () => 'es' }));
jest.mock('../src/hooks/use-storage', () => {
    const { useState } = require('react');
    const initial = { driver: { id: 'driver_1', token: 't', online: true } };
    return { __esModule: true, default: (key, fallback) => useState(initial[key] ?? fallback), storage: { getString: () => 't', removeItem: jest.fn() } };
});
jest.mock('../src/hooks/use-fleetbase', () => () => ({ fleetbase: mockFleetbase, adapter: mockAdapter }));
jest.mock('../src/contexts/LanguageContext', () => ({ useLanguage: () => ({ setLocale: jest.fn() }) }));
jest.mock('../src/contexts/NotificationContext', () => ({ useNotification: () => ({ deviceToken: null }) }));

const { Driver } = require('@fleetbase/sdk');
let auth;
let tree;
let onAppState;
const Probe = () => {
    auth = useAuth();
    return null;
};
const act = (action) => ReactTestRenderer.act(async () => void (await action()));
const open = () =>
    act(() => {
        tree = ReactTestRenderer.create(
            <AuthProvider>
                <Probe />
            </AuthProvider>
        );
    });

beforeEach(() => {
    mockServer = { id: 'driver_1', online: true };
    mockFind.mockReset().mockImplementation(async () => new Driver(mockServer));
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
        onAppState = listener;
        return { remove: jest.fn() };
    });
});
afterEach(() => act(() => tree.unmount()));

it('al abrir la app, si el servidor lo tiene desconectado, sale desconectado y sigue la sesión', async () => {
    mockServer.online = false;
    await open();
    expect(auth.isOnline).toBe(false);
    expect(auth.driver.token).toBe('t');
});

it('lo vuelve a mirar al volver a la app', async () => {
    await open();
    expect(auth.isOnline).toBe(true);
    mockServer.online = false;
    await act(() => onAppState('background'));
    expect(auth.isOnline).toBe(true);
    await act(() => onAppState('active'));
    expect(auth.isOnline).toBe(false);
    expect(mockFind).toHaveBeenCalledTimes(2);
});

it('sin red o sin el dato, no cambia nada', async () => {
    mockFind.mockRejectedValueOnce(new Error('sin red'));
    await open();
    expect(auth.isOnline).toBe(true);
    delete mockServer.online;
    await act(() => onAppState('active'));
    expect(auth.isOnline).toBe(true);
});

it('una respuesta antigua no pisa el interruptor ni resucita una sesión cerrada', async () => {
    let answer;
    const late = () => mockFind.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    late();
    await open();
    mockAdapter.post.mockResolvedValue({ id: 'driver_1', online: false });
    await act(() => auth.toggleOnline(false));
    await act(() => answer(new Driver({ id: 'driver_1', online: true })));
    expect(auth.isOnline).toBe(false);

    late();
    await act(() => void onAppState('active'));
    await act(() => auth.logout());
    await act(() => answer(new Driver({ id: 'driver_1', online: true })));
    expect(auth.driver).toBeNull();
});
