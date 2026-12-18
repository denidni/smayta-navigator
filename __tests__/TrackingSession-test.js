// SmaytaGo: al quedarse sin conductor el GPS se para y borra token y cola; un
// 401 al mandar posiciones cierra la sesión del conductor (no la cuenta Smayta).
import { NativeModules } from 'react-native';

jest.mock('../src/utils/background-location', () => ({ __esModule: true, default: {} }));
const { resetTracking, watchTrackingUnauthorized } = require('../src/utils/tracking-session');
const { clearDriverSession, DRIVER_ISSUER_KEY } = require('../src/utils/driver-session');

test('reset stops tracking, drops the queue and clears the native session, even if a step fails', async () => {
    const calls = [];
    const plugin = {
        stop: jest.fn(async () => calls.push('stop')),
        destroyLocations: jest.fn(async () => {
            calls.push('destroyLocations');
            throw new Error('busy');
        }),
        reset: jest.fn(async () => calls.push('reset')),
    };
    await resetTracking(plugin);
    expect(calls).toEqual(['stop', 'destroyLocations', 'reset']);
});

test('a 401 from the tracking server ends the driver session; other errors do not', () => {
    let handler;
    const remove = jest.fn();
    const plugin = { onHttp: jest.fn((cb) => ((handler = cb), { remove })) };
    const onUnauthorized = jest.fn();
    const stop = watchTrackingUnauthorized(onUnauthorized, plugin);
    handler({ status: 500, success: false });
    handler({ status: 422, success: false });
    expect(onUnauthorized).not.toHaveBeenCalled();
    handler({ status: 401, success: false });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    stop();
    expect(remove).toHaveBeenCalled();
});

test('clearing the driver session leaves the Smayta account alone', () => {
    const values = new Map([
        ['_driver_token', '42|x'],
        ['driver', '{}'],
        ['organizations', '[]'],
        [DRIVER_ISSUER_KEY, '{}'],
        ['_smayta_token', 'legacy-account'],
    ]);
    clearDriverSession({ remove: (k) => values.delete(k) });
    expect([...values.keys()]).toEqual(['_smayta_token']);
});

test('android wrapper: reset calls the native reset and onHttp passes the native 401', async () => {
    const listeners = {};
    NativeModules.SmaytaLocation = {
        reset: jest.fn(() => Promise.resolve({ enabled: false })),
        addListener: jest.fn(),
        removeListeners: jest.fn(),
    };
    let BackgroundLocation;
    jest.isolateModules(() => {
        jest.doMock('react-native/Libraries/EventEmitter/NativeEventEmitter', () => ({
            __esModule: true,
            default: class {
                addListener(name, cb) {
                    listeners[name] = cb;
                    return { remove: () => delete listeners[name] };
                }
            },
        }));
        BackgroundLocation = require('../src/utils/background-location.android').default;
    });
    const success = jest.fn();
    await BackgroundLocation.reset({}, success);
    expect(NativeModules.SmaytaLocation.reset).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledWith({ enabled: false });
    await expect(BackgroundLocation.destroyLocations()).resolves.toBe(true);

    const callback = jest.fn();
    const sub = BackgroundLocation.onHttp(callback);
    listeners['SmaytaLocation.http']({ status: 401, success: false });
    expect(callback).toHaveBeenCalledWith({ status: 401, success: false });
    sub.remove();
    expect(listeners['SmaytaLocation.http']).toBeUndefined();
});
