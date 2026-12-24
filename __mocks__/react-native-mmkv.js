/** Almacén del teléfono en memoria, uno por `id`, para las pruebas. */
const data = {};
const createMMKV = ({ id = 'mmkv.default' } = {}) => {
    const map = (data[id] = data[id] ?? new Map());
    const typed = (type) => (key) => (typeof map.get(key) === type ? map.get(key) : undefined);
    return {
        set: (key, value) => void map.set(key, value),
        getString: typed('string'),
        getBoolean: typed('boolean'),
        getNumber: typed('number'),
        contains: (key) => map.has(key),
        remove: (key) => map.delete(key),
        clearAll: () => map.clear(),
    };
};
module.exports = { createMMKV };
