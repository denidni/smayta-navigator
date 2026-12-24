import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { OrderManagerProvider, useOrderManager } from '../src/contexts/OrderManagerContext';

let mockServer = [];
const mockFleetbase = { orders: { query: jest.fn(async () => mockServer.map((order) => ({ serialize: () => order }))) } };
const mockDriver = { id: 'driver_1' };

// El almacén de verdad (use-storage) sobre una memoria sencilla.
jest.mock('react-native-mmkv', () => ({
    createMMKV: () => {
        const values = new Map();
        const listeners = new Set();
        const changed = (key) => listeners.forEach((listener) => listener(key));
        return {
            contains: (key) => values.has(key),
            getString: (key) => values.get(key),
            getNumber: () => undefined,
            getBoolean: () => undefined,
            set: (key, value) => (values.set(key, value), changed(key)),
            remove: (key) => (values.delete(key), changed(key)),
            addOnValueChangedListener: (listener) => (listeners.add(listener), { remove: () => listeners.delete(listener) }),
        };
    },
}));
jest.mock('@fleetbase/sdk', () => ({
    Order: class Order {
        constructor(json) {
            this.attributes = json;
        }
        get id() {
            return this.attributes.id;
        }
    },
}));
jest.mock('tamagui', () => ({ useTheme: () => ({ '$red-600': { val: 'red' } }) }));
jest.mock('../src/utils', () => ({ isArray: Array.isArray }));
jest.mock('../src/contexts/AuthContext', () => ({ useAuth: () => ({ driver: mockDriver }) }));
jest.mock('../src/hooks/use-fleetbase', () => () => ({ fleetbase: mockFleetbase, adapter: {} }));

let manager;
const Probe = () => {
    manager = useOrderManager();
    return null;
};
const act = (action) => ReactTestRenderer.act(async () => void (await action()));
const ids = (orders) => orders.map((order) => order.id);
const viejo = { id: 'order_viejo', status: 'completed', created_at: '2026-12-24T10:00:00Z' };
const nuevo = { id: 'order_nuevo', status: 'started', created_at: '2026-12-24T14:50:00Z' };

it('una pantalla abierta antes de aceptar no borra de las listas el viaje nuevo', async () => {
    let tree;
    await act(() => {
        tree = ReactTestRenderer.create(
            <OrderManagerProvider>
                <Probe />
            </OrderManagerProvider>
        );
    });
    const deLaPantallaVieja = manager.updateStorageOrder;

    mockServer = [nuevo, viejo];
    await act(() => {
        manager.reloadActiveOrders();
        manager.reloadCurrentOrders();
    });
    expect(ids(manager.allActiveOrders)).toContain('order_nuevo');

    await act(() => deLaPantallaVieja(viejo, ['current', 'active', 'recent']));
    expect(ids(manager.allActiveOrders)).toEqual(['order_nuevo']);
    expect(ids(manager.currentOrders)).toEqual(['order_nuevo', 'order_viejo']);

    await act(() => deLaPantallaVieja({ ...nuevo, status: 'completed' }, ['current', 'active']));
    expect(ids(manager.allActiveOrders)).toEqual([]);
    expect(manager.currentOrders[0].attributes.status).toBe('completed');
    await act(() => tree.unmount());
});
