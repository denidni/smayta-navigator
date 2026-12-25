import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const mockListeners = [];
const mockFindRecord = jest.fn(async (id) => ({ id, serialize: () => ({ id }) }));
const mockReload = jest.fn();
const mockLater = jest.fn((fn) => fn());

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}), useFocusEffect: () => {} }));
jest.mock('../src/utils', () => ({ later: (fn) => mockLater(fn) }));
jest.mock('../src/contexts/NotificationContext', () => {
    const value = { addNotificationListener: (fn) => mockListeners.push(fn), removeNotificationListener: () => {} };
    return { useNotification: () => value };
});
jest.mock('../src/contexts/ChatContext', () => ({ useChat: () => ({ getChannel: jest.fn() }) }));
jest.mock('../src/contexts/OrderManagerContext', () => ({ useOrderManager: () => ({ reloadActiveOrders: mockReload }) }));
jest.mock('../src/hooks/use-fleetbase', () => {
    const value = { fleetbase: { orders: { findRecord: mockFindRecord } } };
    return () => value;
});
jest.mock('../src/components/OfferAlertHost', () => () => null);

const DriverLayout = require('../src/layouts/DriverLayout').default;
const { startBusy } = require('../src/utils/smayta-busy');

const push = { payload: { id: 'order_2', type: 'order_ping' } };

const mount = async () => {
    const navigate = jest.fn();
    await ReactTestRenderer.act(async () => {
        ReactTestRenderer.create(<DriverLayout navigation={{ navigate, getState: () => null }} />);
    });
    return { navigate, notify: mockListeners[mockListeners.length - 1] };
};

it('un aviso de otro viaje no saca al conductor de lo que hace, salvo que lo toque', async () => {
    const { navigate, notify } = await mount();

    const release = startBusy('proof');
    await notify(push, 'received');
    expect(mockReload).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();

    await notify(push, 'opened');
    expect(navigate).toHaveBeenCalledWith('DriverTaskTab', { screen: 'OrderModal', params: { order: { id: 'order_2' } } });

    release();
    navigate.mockClear();
    await notify(push, 'received');
    expect(navigate).toHaveBeenCalledWith('DriverTaskTab', { screen: 'OrderModal', params: { order: { id: 'order_2' } } });
});

it('si empieza a firmar mientras se carga el pedido, tampoco le saca', async () => {
    const { navigate, notify } = await mount();
    let found;
    mockFindRecord.mockReturnValueOnce(new Promise((resolve) => (found = resolve)));
    const handled = notify(push, 'received');
    const release = startBusy('proof');
    found({ id: 'order_2', serialize: () => ({ id: 'order_2' }) });
    await handled;
    release();
    expect(navigate).not.toHaveBeenCalled();
});

it('si empieza a firmar justo antes de abrir la ficha, no se abre; si tocó el aviso, sí', async () => {
    const { navigate, notify } = await mount();
    const modal = ['DriverTaskTab', expect.objectContaining({ screen: 'OrderModal' })];
    for (const [action, opens] of [
        ['received', false],
        ['opened', true],
    ]) {
        navigate.mockClear();
        let open;
        mockLater.mockImplementationOnce((fn) => (open = fn));
        await notify(push, action);
        const release = startBusy('proof');
        open();
        release();
        if (opens) expect(navigate).toHaveBeenCalledWith(...modal);
        else expect(navigate).not.toHaveBeenCalledWith(...modal);
    }
});
