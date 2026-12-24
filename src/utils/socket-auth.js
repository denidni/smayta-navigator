/**
 * Permiso del conductor para los avisos en directo de Fleetbase. Con la
 * protección del canal encendida, cada conductor solo oye lo suyo, y para eso el
 * servidor pide un permiso corto que se saca con la sesión del conductor.
 *
 * - Solo se pide con la sesión del conductor, nunca con la clave de la app: con
 *   esa clave el permiso abriría los canales de toda la empresa.
 * - Se guarda en memoria, no en el móvil.
 * - 404: la protección está apagada en ese servidor y se conecta sin permiso.
 *
 * Es el `authEngine` de socketcluster-client: pide el permiso al conectar y al
 * reconectar (`loadToken`). Aquí además se renueva antes de que caduque.
 */
const MARGIN_MS = 60 * 1000;
const RETRY_MS = 60 * 1000;

export function createSocketAuth({ host, fetchToken = (...args) => fetch(...args), now = () => Date.now() }) {
    let session = null;
    let current = null;
    let pending = null;
    let timer = null;
    let socket = null;
    let settled = Promise.resolve();
    const channels = new Set();

    const clearTimer = () => {
        clearTimeout(timer);
        timer = null;
    };
    const schedule = (ms) => {
        clearTimer();
        timer = setTimeout(() => {
            renew();
        }, ms);
    };

    const request = async (owner) => {
        try {
            const response = await fetchToken(`${String(host).replace(/\/+$/, '')}/v1/socket/token`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${owner}`, 'Content-Type': 'application/json', Accept: 'application/json' },
                body: '{}',
            });
            // Ha salido o ha entrado otro mientras se pedía: este permiso ya no vale.
            if (owner !== session) return null;
            if (response.status === 404) return null;
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const body = await response.json();
            if (owner !== session) return null;
            if (typeof body?.token !== 'string' || !(Number(body.expires_in) > 0)) throw new Error('respuesta sin permiso');
            const life = Number(body.expires_in) * 1000;
            // Uno muy corto se renueva a la mitad, no en bucle.
            const margin = Math.min(MARGIN_MS, life / 2);
            current = { token: body.token, renewAt: now() + life - margin };
            schedule(life - margin);
            return current.token;
        } catch (error) {
            if (owner === session) {
                console.warn('No se ha podido pedir el permiso de los avisos en directo:', error?.message);
                schedule(RETRY_MS);
            }
            return null;
        }
    };

    /** Permiso vigente, o uno nuevo. Varias peticiones a la vez comparten la misma. */
    const load = () => {
        if (!session) return Promise.resolve(null);
        if (current && now() < current.renewAt) return Promise.resolve(current.token);
        if (pending?.owner === session) return pending.promise;
        const owner = session;
        const promise = request(owner).finally(() => {
            if (pending?.promise === promise) pending = null;
        });
        pending = { owner, promise };
        return promise;
    };

    /** Pide otro si hace falta, lo presenta y vuelve a los canales de los que el servidor lo sacó. */
    const renew = async () => {
        const token = await load();
        if (!token || !socket || socket.state !== 'open') return;
        try {
            const status = await socket.authenticate(token);
            if (status && !status.isAuthenticated) throw status.authError || new Error('permiso rechazado');
            for (const name of channels) {
                if (socket.channelState?.(name) === 'unsubscribed') socket.subscribe(name);
            }
        } catch (error) {
            console.warn('No se ha podido renovar el permiso de los avisos en directo:', error?.message);
            if (session) schedule(RETRY_MS);
        }
    };

    const change = async (next) => {
        const before = session;
        session = next;
        current = null;
        clearTimer();
        if (before && socket?.state === 'open') {
            try {
                await socket.deauthenticate();
            } catch (error) {
                console.warn('No se ha podido quitar el permiso de los avisos en directo:', error?.message);
            }
        }
        if (session === next && next) await renew();
    };

    return {
        engine: {
            loadToken: () => load(),
            saveToken: async (name, token) => token,
            removeToken: async () => {
                const old = current?.token ?? null;
                current = null;
                return old;
            },
        },
        attach: (value) => {
            socket = value;
        },
        /** La sesión del conductor ha cambiado: al entrar se presenta su permiso, al salir se quita. */
        setSession: (value) => {
            const next = value || null;
            if (next !== session) settled = change(next);
            return settled;
        },
        /**
         * Espera a que la sesión recién cambiada tenga su permiso presentado. Las
         * pantallas se suscriben un instante antes de que llegue aquí la sesión nueva,
         * y un «no» del servidor dura 30 segundos. Tope: los avisos no pueden bloquearse.
         */
        ready: async (maxMs = 10 * 1000) => {
            await new Promise((resolve) => setTimeout(resolve, 0));
            let limit;
            await Promise.race([
                settled,
                new Promise((resolve) => {
                    limit = setTimeout(resolve, maxMs);
                }),
            ]);
            clearTimeout(limit);
        },
        watch: (name) => channels.add(name),
        unwatch: (name) => channels.delete(name),
        unwatchAll: () => channels.clear(),
        stop: () => {
            clearTimer();
            session = null;
            current = null;
            socket = null;
            channels.clear();
        },
    };
}

/**
 * Se suscribe a un canal y espera a que el servidor diga que sí o que no. El de
 * un viaje se rechaza mientras no es del conductor (una oferta sin aceptar), y el
 * servidor recuerda ese «no» 30 segundos: por eso se vuelve a probar. `null`: no
 * se ha podido.
 */
export async function subscribeWithRetry(socket, name, { attempts = 6, waitMs = 31 * 1000, wait = (ms) => new Promise((r) => setTimeout(r, ms)), active = () => true } = {}) {
    for (let attempt = 1; attempt <= attempts && active(); attempt++) {
        const channel = socket.subscribe(name);
        if (channel.isSubscribed()) return channel;
        const accepted = await Promise.race([
            channel
                .listener('subscribe')
                .once()
                .then(() => true),
            channel
                .listener('subscribeFail')
                .once()
                .then(() => false),
        ]);
        if (accepted) return channel;
        if (attempt < attempts) await wait(waitMs);
    }
    return null;
}
