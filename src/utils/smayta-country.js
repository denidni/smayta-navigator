// El cliente de cada país solo manda la cuenta de Smayta al servidor de ese país.
const hosts = {
    es: ['api.smayta.es', 'api.2-29-220-121.sslip.io'],
    dz: ['api.smayta.dz', 'api.2-31-208-62.sslip.io'],
};
function apiForCountry(get) {
    const country = String(get('DEFAULT_COUNTRY', '')).trim().toLowerCase();
    const identifier = String(get('APP_IDENTIFIER', '')).trim();
    const expected = country === 'dz' ? 'com.smayta.transporte.dz' : 'com.smayta.transporte';
    if (!hosts[country] || ![expected, expected + '.pruebas'].includes(identifier)) throw Error('network');
    const value = String(get('SMAYTA_API_URL', '')).trim().replace(/\/+$/, '');
    const match = /^(https?):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?(\/[^?#]*)?$/i.exec(value);
    if (!match) throw Error('network');
    const host = match[2].toLowerCase();
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(host) && get('SMAYTA_ENTORNO', '') === 'pruebas';
    if (!local && (match[1].toLowerCase() !== 'https' || !hosts[country].includes(host))) throw Error('network');
    return value;
}
module.exports = {apiForCountry};
