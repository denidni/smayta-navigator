import { AppState, Platform, Vibration } from 'react-native';
import { Notifications } from 'react-native-notifications';

const mockPrefs = {};
jest.mock('../src/utils/smayta-local', () => ({ alertPref: (pref) => mockPrefs[pref] ?? true }));
jest.mock('react-native-notifications', () => ({
    Notifications: {
        setNotificationChannel: jest.fn(),
        postLocalNotification: jest.fn(),
        cancelLocalNotification: jest.fn(),
        ios: { removeDeliveredNotifications: jest.fn() },
    },
}));

describe('sonido y vibración de la oferta', () => {
    let ringer;
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        ['sound', 'vibration'].forEach((pref) => delete mockPrefs[pref]);
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
        jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
        jest.spyOn(Vibration, 'cancel').mockImplementation(() => {});
        jest.isolateModules(() => {
            ringer = require('../src/utils/offer-ringer');
        });
    });
    afterEach(() => jest.useRealTimers());

    it('crea el canal de Android con el tono propio una sola vez', () => {
        ringer.ensureOfferChannel('Ofertas de viaje', 'Suena y vibra', { noVibration: 'Sin vibrar', silent: 'En silencio' });
        ringer.ensureOfferChannel('Ofertas de viaje', 'Suena y vibra', { noVibration: 'Sin vibrar', silent: 'En silencio' });
        // El normal, el que no vibra y el que no suena.
        expect(Notifications.setNotificationChannel).toHaveBeenCalledTimes(3);
        expect(Notifications.setNotificationChannel).toHaveBeenCalledWith(
            expect.objectContaining({ channelId: 'smayta_ofertas', importance: 5, soundFile: 'smayta_oferta.wav', enableVibration: true })
        );
    });

    it('suena y vibra hasta que se contesta, y en los últimos segundos vibra más seguido', () => {
        ringer.startRinging('x:trof_1', { title: 'Viaje para ti', body: 'C/ Mayor 1' }, 90);
        expect(Vibration.vibrate).toHaveBeenCalledWith(expect.any(Array), true);
        expect(Notifications.postLocalNotification).toHaveBeenCalledWith(
            expect.objectContaining({ title: 'Viaje para ti', sound: 'smayta_oferta.wav', android_channel_id: 'smayta_ofertas', smayta_offer: 'x:trof_1' }),
            ringer.OFFER_NOTIFICATION_ID
        );
        // Repite el tono mientras espera.
        jest.advanceTimersByTime(ringer.RING_EVERY_MS * 3);
        expect(Notifications.postLocalNotification).toHaveBeenCalledTimes(4);
        // La misma oferta no vuelve a empezar.
        ringer.startRinging('x:trof_1', { title: 'Viaje para ti', body: '' }, 80);
        expect(Notifications.postLocalNotification).toHaveBeenCalledTimes(4);

        ringer.updateRinging('x:trof_1', 8);
        expect(Vibration.vibrate).toHaveBeenLastCalledWith([0, 400, 200, 400, 200], true);

        ringer.stopRinging();
        expect(Vibration.cancel).toHaveBeenCalled();
        expect(Notifications.cancelLocalNotification).toHaveBeenCalledWith(ringer.OFFER_NOTIFICATION_ID);
        expect(ringer.isRinging()).toBe(false);
        jest.advanceTimersByTime(ringer.RING_EVERY_MS * 3);
        expect(Notifications.postLocalNotification).toHaveBeenCalledTimes(4);
    });

    it('respeta lo que el conductor ha apagado', () => {
        const start = (key) => ringer.startRinging(key, { title: 'Viaje para ti', body: '' }, 90);
        const posted = () => Notifications.postLocalNotification.mock.calls.at(-1)[0];

        mockPrefs.vibration = false;
        start('a');
        expect(Vibration.vibrate).not.toHaveBeenCalled();
        expect(posted()).toMatchObject({ sound: 'smayta_oferta.wav', android_channel_id: 'smayta_ofertas_sin_vibrar' });
        ringer.updateRinging('a', 8);
        expect(Vibration.vibrate).not.toHaveBeenCalled();
        ringer.stopRinging();

        // Sin sonido: con la app delante no sale nada; detrás, un aviso callado y una sola vez.
        Notifications.postLocalNotification.mockClear();
        mockPrefs.sound = false;
        AppState.currentState = 'active';
        start('b');
        expect(Notifications.postLocalNotification).not.toHaveBeenCalled();
        ringer.stopRinging();
        AppState.currentState = 'background';
        start('c');
        jest.advanceTimersByTime(ringer.RING_EVERY_MS * 3);
        expect(Notifications.postLocalNotification).toHaveBeenCalledTimes(1);
        expect(posted()).toMatchObject({ android_channel_id: 'smayta_ofertas_silencio' });
        expect(posted().sound).toBeUndefined();
        AppState.currentState = 'active';
        ringer.stopRinging();
    });

    it('sin sonido, si se va de la app con la oferta pendiente, sale el aviso callado una vez', () => {
        const remove = jest.fn();
        let change;
        const listen = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
            change = fn;
            return { remove };
        });
        const go = (state) => {
            AppState.currentState = state;
            change(state);
        };
        mockPrefs.sound = false;
        AppState.currentState = 'active';
        ringer.startRinging('d', { title: 'Viaje para ti', body: '' }, 90);
        go('inactive');
        expect(Notifications.postLocalNotification).not.toHaveBeenCalled();
        go('background');
        expect(Notifications.postLocalNotification).toHaveBeenCalledTimes(1);
        expect(Notifications.postLocalNotification.mock.calls[0][0]).toMatchObject({ smayta_offer: 'd', android_channel_id: 'smayta_ofertas_silencio' });
        expect(remove).toHaveBeenCalledTimes(1);
        ringer.stopRinging();

        // Contestada con la app delante: ya no queda nada escuchando.
        AppState.currentState = 'active';
        ringer.startRinging('e', { title: 'Viaje para ti', body: '' }, 90);
        ringer.stopRinging();
        expect(remove).toHaveBeenCalledTimes(2);
        listen.mockRestore();
        AppState.currentState = 'active';
    });
});
