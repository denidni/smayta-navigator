import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const mockListeners = [];
const mockFindRecord = jest.fn(async (id) => ({ id, serialize: () => ({ id }) }));
const mockReload = jest.fn();

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({}), useFocusEffect: () => {} }));
jest.mock('../src/utils', () => ({ later: (fn) => fn() }));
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

it('un aviso de otro viaje no saca al conductor de lo que hace, salvo que lo toque', async () => {
    const navigate = jest.fn();
    await ReactTestRenderer.act(async () => {
        ReactTestRenderer.create(<DriverLayout navigation={{ navigate, getState: () => null }} />);
    });
    const notify = mockListeners[mockListeners.length - 1];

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
