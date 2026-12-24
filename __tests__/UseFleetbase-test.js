import React from 'react';
import { act, create } from 'react-test-renderer';
import useFleetbase from '../src/hooks/use-fleetbase';

let mockKey;
let mockToken;
let mockEntorno;
beforeEach(() => { mockToken = undefined; mockEntorno = ''; });
jest.mock('../src/utils', () => ({ config: (name, defecto) => (name === 'SMAYTA_ENTORNO' ? mockEntorno : defecto) }));
const mockResolve = (name) => (name === 'FLEETBASE_KEY' ? mockKey : 'https://fleetbase.invalid');
jest.mock('../src/contexts/ConfigContext', () => ({ useConfig: () => ({ resolveConnectionConfig: mockResolve }) }));
jest.mock('../src/hooks/use-storage', () => ({ __esModule: true, default: () => [mockToken, jest.fn()] }));

const montar = () => {
    let api;
    const Sonda = () => { api = useFleetbase(); return null; };
    act(() => { create(<Sonda />); });
    return api;
};

describe('Cliente de Fleetbase', () => {
    it.each(['', undefined])('sin clave (%p) no se cierra y avisa de que falta la configuración', (clave) => {
        mockKey = clave;
        const api = montar();
        expect(api.fleetbase).toBeNull();
        expect(api.adapter).toBeNull();
        expect(api.hasFleetbaseConfig()).toBe(false);
    });
    it('con clave crea el cliente', () => {
        mockKey = 'flb_test_inventada';
        const api = montar();
        expect(api.adapter).toBeTruthy();
        expect(api.hasFleetbaseConfig()).toBe(true);
    });
    it('sin clave pero con la sesión guardada, sigue abriendo la sesión', () => {
        mockKey = '';
        mockToken = 'sesion_inventada';
        const api = montar();
        expect(api.adapter).toBeTruthy();
        expect(api.hasFleetbaseConfig()).toBe(true);
    });
    it('al entrar, el cliente pasa a la sesión en el mismo render', () => {
        mockKey = 'flb_platform_inventado';
        const vistos = [];
        const Sonda = () => {
            const { adapter } = useFleetbase();
            vistos.push([mockToken, JSON.stringify(adapter.headers ?? adapter.options ?? adapter)]);
            return null;
        };
        let arbol;
        act(() => { arbol = create(<Sonda />); });
        mockToken = 'sesion_inventada';
        act(() => { arbol.update(<Sonda />); });
        const conSesion = vistos.filter(([token]) => token);
        expect(conSesion.length).toBeGreaterThan(0);
        conSesion.forEach(([, cabeceras]) => {
            expect(cabeceras).toContain('sesion_inventada');
            expect(cabeceras).not.toContain('flb_platform_inventado');
        });
    });
    it.each(['flb_live_inventada', 'flb_test_inventada', 'otra'])('en pruebas no usa %s, que no es un token de plataforma', (clave) => {
        mockEntorno = 'pruebas';
        mockKey = clave;
        const api = montar();
        expect(api.fleetbase).toBeNull();
        expect(api.hasFleetbaseConfig()).toBe(false);
    });
    it('en pruebas usa el token de plataforma', () => {
        mockEntorno = 'pruebas';
        mockKey = 'flb_platform_inventado';
        const api = montar();
        expect(api.adapter).toBeTruthy();
        expect(api.hasFleetbaseConfig()).toBe(true);
    });
});
