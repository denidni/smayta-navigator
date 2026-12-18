import { Platform, Vibration } from 'react-native';
import { Notifications } from 'react-native-notifications';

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
        Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
        jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {});
        jest.spyOn(Vibration, 'cancel').mockImplementation(() => {});
        jest.isolateModules(() => {
            ringer = require('../src/utils/offer-ringer');
        });
    });
    afterEach(() => jest.useRealTimers());

    it('crea el canal de Android con el tono propio una sola vez', () => {
        ringer.ensureOfferChannel('Ofertas de viaje', 'Suena y vibra');
        ringer.ensureOfferChannel('Ofertas de viaje', 'Suena y vibra');
        expect(Notifications.setNotificationChannel).toHaveBeenCalledTimes(1);
        expect(Notifications.setNotificationChannel).toHaveBeenCalledWith(expect.objectContaining({ channelId: 'smayta_ofertas', importance: 5, soundFile: 'smayta_oferta.wav', enableVibration: true }));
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
});
