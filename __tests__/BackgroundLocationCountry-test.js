import { countryBackgroundLocation } from '../src/utils/background-location-routing';

const fake = (url, count) => ({
    stop: jest.fn(async () => undefined),
    getState: jest.fn(async () => ({url})),
    getCount: jest.fn(async () => count),
    ready: jest.fn(async config => config),
});
test('no reasigna posiciones iOS al cambiar de país o conductor', async () => {
    const plugin = fake('https://es.invalid/drivers/uno/track', 2);
    const wrapped = countryBackgroundLocation(plugin);
    await expect(wrapped.ready({url:'https://dz.invalid/drivers/dos/track'})).rejects.toThrow('SMAYTA_LOCATION_PENDING_DESTINATION');
    expect(plugin.stop).toHaveBeenCalledTimes(1);
    expect(plugin.ready).not.toHaveBeenCalled();
    await expect(wrapped.ready({url:'https://es.invalid/drivers/tres/track'})).rejects.toThrow('SMAYTA_LOCATION_PENDING_DESTINATION');
    expect(plugin.ready).not.toHaveBeenCalled();
});
test('permite renovar credenciales del mismo destino sin borrar la cola', async () => {
    const plugin=fake('https://es.invalid/drivers/uno/track',2);
    const config={url:'https://es.invalid/drivers/uno/track',headers:{Authorization:'ficticio'}};
    await expect(countryBackgroundLocation(plugin).ready(config)).resolves.toEqual(config);
    expect(plugin.ready).toHaveBeenCalledWith(config);
});
test('permite otro destino cuando la cola está vacía', async () => {
    const plugin=fake('https://es.invalid/drivers/uno/track',0);
    const config={url:'https://dz.invalid/drivers/dos/track'};
    await expect(countryBackgroundLocation(plugin).ready(config)).resolves.toEqual(config);
    expect(plugin.ready).toHaveBeenCalledWith(config);
});
test('si no puede leer la cola no cambia su configuración',async()=>{
    const plugin=fake('https://es.invalid/drivers/uno/track',0);
    plugin.getCount.mockRejectedValue(Error('unavailable'));
    await expect(countryBackgroundLocation(plugin).ready({url:'https://dz.invalid/drivers/dos/track'})).rejects.toThrow('unavailable');
    expect(plugin.ready).not.toHaveBeenCalled();
});
