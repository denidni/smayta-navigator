import { createSocketAuth, subscribeWithRetry } from '../src/utils/socket-auth';

const respuesta = (body, status = 200) => ({ status, ok: status < 300, json: async () => body });
const socketDe = () => ({
    state: 'open',
    authenticate: jest.fn(async () => ({ isAuthenticated: true })),
    deauthenticate: jest.fn(async () => {}),
    subscribe: jest.fn(),
    channelState: jest.fn(() => 'unsubscribed'),
});

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

describe('Permiso de los avisos en directo', () => {
    it('sin sesión no pide nada: nunca usa la clave de la app', async () => {
        const fetchToken = jest.fn();
        const auth = createSocketAuth({ host: 'https://f.invalid', fetchToken });
        await expect(auth.engine.loadToken()).resolves.toBeNull();
        expect(fetchToken).not.toHaveBeenCalled();
    });

    it('lo pide una vez con la sesión del conductor y lo reutiliza', async () => {
        const fetchToken = jest.fn(async () => respuesta({ token: 'p1', expires_in: 900 }));
        const auth = createSocketAuth({ host: 'https://f.invalid/', fetchToken });
        auth.setSession('sesion');
        await expect(Promise.all([auth.engine.loadToken(), auth.engine.loadToken()])).resolves.toEqual(['p1', 'p1']);
        await auth.engine.loadToken();
        expect(fetchToken).toHaveBeenCalledTimes(1);
        const [url, opciones] = fetchToken.mock.calls[0];
        expect(url).toBe('https://f.invalid/v1/socket/token');
        expect(opciones.headers.Authorization).toBe('Bearer sesion');
        auth.stop();
    });

    it('lo renueva un minuto antes de caducar y vuelve a los canales perdidos', async () => {
        let n = 0;
        const fetchToken = jest.fn(async () => respuesta({ token: `p${++n}`, expires_in: 900 }));
        const auth = createSocketAuth({ host: 'https://f.invalid', fetchToken });
        const socket = socketDe();
        auth.attach(socket);
        await auth.setSession('sesion');
        auth.watch('driver.1');
        socket.subscribe.mockClear();
        await jest.advanceTimersByTimeAsync(839 * 1000);
        expect(socket.authenticate).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(2 * 1000);
        expect(socket.authenticate).toHaveBeenLastCalledWith('p2');
        expect(socket.subscribe).toHaveBeenCalledWith('driver.1');
        auth.stop();
    });

    it('con la protección apagada (404) conecta sin permiso y no insiste', async () => {
        const fetchToken = jest.fn(async () => respuesta({}, 404));
        const auth = createSocketAuth({ host: 'https://f.invalid', fetchToken });
        const socket = socketDe();
        auth.attach(socket);
        await auth.setSession('sesion');
        await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
        expect(fetchToken).toHaveBeenCalledTimes(1);
        expect(socket.authenticate).not.toHaveBeenCalled();
    });

    it('si falla la petición o el servidor rechaza el permiso, prueba otra vez al minuto', async () => {
        const fetchToken = jest.fn().mockRejectedValueOnce(new Error('sin red')).mockImplementation(async () => respuesta({ token: 'p', expires_in: 900 }));
        const auth = createSocketAuth({ host: 'https://f.invalid', fetchToken });
        const socket = socketDe();
        socket.authenticate.mockResolvedValueOnce({ isAuthenticated: false });
        auth.attach(socket);
        await auth.setSession('sesion');
        expect(socket.authenticate).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(60 * 1000);
        expect(socket.authenticate).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(60 * 1000);
        expect(socket.authenticate).toHaveBeenCalledTimes(2);
        auth.stop();
    });

    it('al salir quita el permiso y descarta el que estaba pidiendo', async () => {
        let contestar;
        const fetchToken = jest.fn(() => new Promise((resolve) => (contestar = resolve)));
        const auth = createSocketAuth({ host: 'https://f.invalid', fetchToken });
        const socket = socketDe();
        auth.attach(socket);
        const entrada = auth.setSession('sesion');
        await auth.setSession(undefined);
        contestar(respuesta({ token: 'viejo', expires_in: 900 }));
        await entrada;
        expect(socket.deauthenticate).toHaveBeenCalledTimes(1);
        expect(socket.authenticate).not.toHaveBeenCalled();
        await expect(auth.engine.loadToken()).resolves.toBeNull();
    });
});

describe('Suscripción a un canal', () => {
    const canal = (resultado) => ({
        isSubscribed: () => false,
        listener: (nombre) => ({ once: () => (nombre === resultado ? Promise.resolve() : new Promise(() => {})) }),
    });

    it('un viaje sin aceptar se rechaza; se vuelve a probar y entra', async () => {
        const bueno = canal('subscribe');
        const socket = { subscribe: jest.fn().mockReturnValueOnce(canal('subscribeFail')).mockReturnValue(bueno) };
        const wait = jest.fn(async () => {});
        await expect(subscribeWithRetry(socket, 'order.1', { wait })).resolves.toBe(bueno);
        expect(wait).toHaveBeenCalledWith(31 * 1000);
    });

    it('no se queda colgado si siempre se rechaza', async () => {
        const socket = { subscribe: jest.fn(() => canal('subscribeFail')) };
        await expect(subscribeWithRetry(socket, 'order.1', { attempts: 3, wait: async () => {} })).resolves.toBeNull();
        expect(socket.subscribe).toHaveBeenCalledTimes(3);
    });
});
