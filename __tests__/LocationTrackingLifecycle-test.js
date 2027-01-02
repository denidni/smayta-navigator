import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { View } from 'react-native';
import BackgroundGeolocation from '../src/utils/background-location';
import BackgroundFetch from 'react-native-background-fetch';
import { check, request, RESULTS } from 'react-native-permissions';
import { LocationProvider, isLocationTrackingAllowed, useLocation } from '../src/contexts/LocationContext';

let mockAuthState;
const mockSetLocation = jest.fn();
const mockAdapter = { host: 'https://api.fleetbase.io', namespace: 'fleet-ops/v1' };

jest.mock('react-native-permissions', () => ({
    check: jest.fn(),
    request: jest.fn(),
    PERMISSIONS: {
        ANDROID: { ACCESS_FINE_LOCATION: 'android.permission.ACCESS_FINE_LOCATION' },
        IOS: { LOCATION_WHEN_IN_USE: 'ios.permission.LOCATION_WHEN_IN_USE' },
    },
    RESULTS: { DENIED: 'denied', BLOCKED: 'blocked', GRANTED: 'granted' },
}));

jest.mock('../src/utils/background-location', () => ({
    __esModule: true,
    default: {
        DESIRED_ACCURACY_HIGH: 1,
        getCurrentPosition: jest.fn(),
        onLocation: jest.fn(() => ({ remove: jest.fn() })),
        onMotionChange: jest.fn(() => ({ remove: jest.fn() })),
        ready: jest.fn((config, callback) => callback?.({ enabled: false })),
        start: jest.fn((callback) => callback()),
        stop: jest.fn((callback) => callback()),
    },
}));

jest.mock('react-native-background-fetch', () => ({
    __esModule: true,
    default: {
        configure: jest.fn(),
        finish: jest.fn(),
        stop: jest.fn(),
    },
}));

jest.mock('@fleetbase/sdk', () => ({
    Place: class Place {},
    Point: class Point {},
}));

jest.mock('../src/utils/localize', () => ({
    translate: (key) => key,
}));

jest.mock('../src/contexts/AuthContext', () => ({
    useAuth: () => mockAuthState,
}));

jest.mock('../src/hooks/use-storage', () => () => [{}, mockSetLocation]);
jest.mock('../src/hooks/use-fleetbase', () => () => ({ adapter: mockAdapter }));
jest.mock('../src/utils', () => ({
    isEmpty: (value) => !value || Object.keys(value).length === 0,
}));

const driver = { id: 'driver-1' };
const renderProvider = () => (
    <LocationProvider>
        <View />
    </LocationProvider>
);

describe('location tracking lifecycle', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        Object.defineProperty(require('react-native').Platform, 'OS', { configurable: true, value: 'android' });
        mockAuthState = { driver, isOnline: true, trackDriver: jest.fn() };
        check.mockResolvedValue(RESULTS.GRANTED);
        BackgroundGeolocation.getCurrentPosition.mockResolvedValue({ coords: { latitude: 1, longitude: 2 } });
    });

    test('requires a driver, online state, and granted permission', () => {
        expect(isLocationTrackingAllowed({ driver, isOnline: true, permissionStatus: RESULTS.GRANTED })).toBe(true);
        expect(isLocationTrackingAllowed({ driver: null, isOnline: true, permissionStatus: RESULTS.GRANTED })).toBe(false);
        expect(isLocationTrackingAllowed({ driver, isOnline: false, permissionStatus: RESULTS.GRANTED })).toBe(false);
        expect(isLocationTrackingAllowed({ driver, isOnline: true, permissionStatus: RESULTS.DENIED })).toBe(false);
    });

    test('starts native geolocation and background fetch only for an authenticated online driver with permission', async () => {
        await ReactTestRenderer.act(async () => {
            ReactTestRenderer.create(renderProvider());
        });

        expect(BackgroundGeolocation.ready).toHaveBeenCalled();
        expect(BackgroundGeolocation.start).toHaveBeenCalled();
        expect(BackgroundFetch.configure).toHaveBeenCalled();
    });

    test('does not initialize tracking when permission is denied', async () => {
        check.mockResolvedValue(RESULTS.DENIED);

        await ReactTestRenderer.act(async () => {
            ReactTestRenderer.create(renderProvider());
        });

        expect(BackgroundGeolocation.ready).not.toHaveBeenCalled();
        expect(BackgroundGeolocation.start).not.toHaveBeenCalled();
        expect(BackgroundFetch.configure).not.toHaveBeenCalled();
        expect(BackgroundGeolocation.stop).toHaveBeenCalled();
        expect(BackgroundFetch.stop).toHaveBeenCalled();
    });

    test('gives the current position while offline, without tracking or sending it to Fleetbase', async () => {
        mockAuthState = { ...mockAuthState, isOnline: false };
        let value;
        const Probe = () => {
            value = useLocation();
            return null;
        };
        await ReactTestRenderer.act(async () => {
            ReactTestRenderer.create(
                <LocationProvider>
                    <Probe />
                </LocationProvider>
            );
        });
        request.mockResolvedValue(RESULTS.GRANTED);
        // Sin señal, Android devuelve la última conocida: si es vieja, no vale.
        const at = (ms) => ({ coords: { latitude: 1, longitude: 2 }, timestamp: new Date(Date.now() - ms).toISOString() });
        BackgroundGeolocation.getCurrentPosition.mockResolvedValueOnce(at(5 * 60 * 1000));
        expect(await value.currentPosition(true)).toBeNull();
        const fresh = at(5000);
        BackgroundGeolocation.ready.mockClear();
        BackgroundGeolocation.getCurrentPosition.mockResolvedValueOnce(fresh);
        expect(await value.currentPosition(true)).toEqual(fresh);
        expect(BackgroundGeolocation.ready).toHaveBeenCalledTimes(1);
        expect(BackgroundGeolocation.start).not.toHaveBeenCalled();
        expect(mockAuthState.trackDriver).not.toHaveBeenCalled();
        request.mockResolvedValue(RESULTS.DENIED);
        expect(await value.currentPosition(true)).toBeNull();
    });

    test('stops geolocation and background fetch when the driver goes offline or logs out', async () => {
        let renderer;
        await ReactTestRenderer.act(async () => {
            renderer = ReactTestRenderer.create(renderProvider());
        });

        jest.clearAllMocks();
        mockAuthState = { ...mockAuthState, isOnline: false };
        await ReactTestRenderer.act(async () => {
            renderer.update(renderProvider());
        });

        expect(BackgroundGeolocation.stop).toHaveBeenCalled();
        expect(BackgroundFetch.stop).toHaveBeenCalled();

        jest.clearAllMocks();
        mockAuthState = { ...mockAuthState, driver: null };
        await ReactTestRenderer.act(async () => {
            renderer.update(renderProvider());
        });

        expect(BackgroundGeolocation.stop).toHaveBeenCalled();
        expect(BackgroundFetch.stop).toHaveBeenCalled();
    });
});
