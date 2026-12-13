// El cliente de cada país solo manda la cuenta de Smayta al servidor de ese país.
const hosts = {
    es: ['api.smayta.es', 'api.2-29-220-121.sslip.io'],
    dz: ['api.smayta.dz', 'api.2-31-208-62.sslip.io'],
};
function apiForCountry(get) {
    const country = String(get('DEFAULT_COUNTRY', '')).trim().toLowerCase();
    const identifier = String(get('APP_IDENTIFIER', '')).trim();
    const expected = 'com.smayta.transporte';
    if (!hosts[country] || ![expected, expected + '.pruebas'].includes(identifier)) throw Error('network');
    const value = String(get('SMAYTA_API_URL', '')).trim().replace(/\/+$/, '');
    const match = /^(https?):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?(\/[^?#]*)?$/i.exec(value);
    if (!match) throw Error('network');
    const host = match[2].toLowerCase();
    const environment=String(get('SMAYTA_ENTORNO',''));
    if(!['pruebas','produccion'].includes(environment))throw Error('network');
    if(match[4]&&match[4]!=='/')throw Error('network');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(host) && get('SMAYTA_ENTORNO', '') === 'pruebas';
    if (!local && (match[1].toLowerCase() !== 'https' || !hosts[country].filter(name=>environment==='pruebas'?name.endsWith('.sslip.io'):!name.endsWith('.sslip.io')).includes(host))) throw Error('network');
    return value;
}
const checks = new Map();
function verifyApiCountry(get, fetcher = (...args) => fetch(...args)) {
    const country = String(get('DEFAULT_COUNTRY','')).toLowerCase();
    const base = apiForCountry(get), key = country + '|' + base;
    if (!checks.has(key)) checks.set(key, (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(),15000);
        try {
            const response = await fetcher(base + '/vendor/alta/pais',{credentials:'omit',redirect:'error',signal:controller.signal,headers:{accept:'application/json'}});
            if(!response.ok)throw Error('network');
            const data = await response.json();
            if(data.country!==country||data.currency_code!==(country==='dz'?'dzd':'eur'))throw Error('network');
        } finally {clearTimeout(timeout);}
    })().catch(error=>{checks.delete(key);throw error;}));
    return checks.get(key);
}
module.exports = {apiForCountry,verifyApiCountry};
