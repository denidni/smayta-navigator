/** iOS conserva su cola nativa: no permite cambiar de destino mientras queden posiciones. */
export function countryBackgroundLocation(plugin) {
    let tail = Promise.resolve();
    const configure = config => {
        const operation = tail.then(async () => {
            await plugin.stop();
            const state = await plugin.getState();
            const nextUrl = config.url ?? state.url;
            if (nextUrl !== state.url && await plugin.getCount() > 0) {
                throw new Error('SMAYTA_LOCATION_PENDING_DESTINATION');
            }
            return plugin.ready(config);
        });
        tail = operation.catch(() => undefined);
        return operation;
    };
    const callbacks = (promise, success, failure) => {
        promise.then(value => success?.(value), error => failure?.(error));
        return promise;
    };
    const wrapper = Object.create(plugin);
    wrapper.ready = (config = {}, success, failure) => callbacks(configure(config), success, failure);
    wrapper.setConfig = wrapper.ready;
    return wrapper;
}
