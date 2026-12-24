import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import socketClusterClient from 'socketcluster-client';
import { consumeAsyncIterator } from '../utils';
import { useConfig } from './ConfigContext';
import useStorage from '../hooks/use-storage';
import { createSocketAuth, subscribeWithRetry } from '../utils/socket-auth';

const SocketClusterContext = createContext(null);

/**
 * SocketClusterProvider component that initializes the socket connection
 * and provides socket-related functionalities to its children.
 */
export const SocketClusterProvider = ({ children }) => {
    const { resolveConnectionConfig } = useConfig();
    const [socket, setSocket] = useState(null);
    const [isConnected, setIsConnected] = useState(false);
    const [error, setError] = useState(null);
    const [driverToken] = useStorage('_driver_token');
    const authRef = useRef(null);

    useEffect(() => {
        // Initialize the socket connection
        const options = {
            hostname: resolveConnectionConfig('SOCKETCLUSTER_HOST'),
            port: resolveConnectionConfig('SOCKETCLUSTER_PORT'),
            path: resolveConnectionConfig('SOCKETCLUSTER_PATH'),
            secure: resolveConnectionConfig('SOCKETCLUSTER_SECURE'),
        };

        const auth = createSocketAuth({ host: resolveConnectionConfig('FLEETBASE_HOST') });
        auth.setSession(driverToken);
        authRef.current = auth;
        const scSocket = socketClusterClient.create({ ...options, authEngine: auth.engine });
        auth.attach(scSocket);

        // Define handlers for socket events
        const handleConnect = () => {
            setIsConnected(true);
            console.log('Socket connected.');
        };

        const handleDisconnect = () => {
            setIsConnected(false);
            console.log('Socket disconnected.');
        };

        const handleError = (err) => {
            setError(err);
            console.warn('Socket encountered error:', err);
        };

        // Attach event listeners using AsyncIterator
        const connectListener = scSocket.listener('connect');
        const disconnectListener = scSocket.listener('disconnect');
        const errorListener = scSocket.listener('error');

        // Start consuming the AsyncIterators
        const stopConnect = consumeAsyncIterator(connectListener, handleConnect, handleError);
        const stopDisconnect = consumeAsyncIterator(disconnectListener, handleDisconnect, handleError);
        const stopError = consumeAsyncIterator(errorListener, handleError, handleError);

        setSocket(scSocket);

        // Cleanup on unmount
        return () => {
            // Stop all iterations
            stopConnect();
            stopDisconnect();
            stopError();

            auth.stop();
            scSocket.disconnect();
            console.log('Socket connection closed.');
        };
    }, []);

    // Entra, sale o cambia de organización: el permiso de antes ya no vale.
    useEffect(() => {
        authRef.current?.setSession(driverToken);
    }, [driverToken]);

    /**
     * Subscribes to a specific channel.
     * @param {string} channelName - The name of the channel to subscribe to.
     * @returns {Channel|null} The subscribed channel instance or null if subscription fails.
     */
    const subscribeChannel = useCallback(
        async (channelName) => {
            if (!socket) {
                console.warn('Socket not initialized.');
                return null;
            }

            try {
                const auth = authRef.current;
                await auth?.ready();
                auth?.watch(channelName);
                const channel = await subscribeWithRetry(socket, channelName, { active: () => authRef.current === auth });
                if (!channel) {
                    auth?.unwatch(channelName);
                    console.warn(`Channel "${channelName}" was rejected.`);
                    return null;
                }
                console.log(`Subscribed to channel "${channelName}".`);
                return channel;
            } catch (err) {
                console.warn(`Failed to subscribe to channel "${channelName}":`, err);
                return null;
            }
        },
        [socket]
    );

    /**
     * Closes a specific channel gracefully.
     * @param {string} channelName - The name of the channel to close.
     */
    const closeChannel = useCallback(
        async (channelName) => {
            if (!socket) {
                console.warn('Socket not initialized.');
                return;
            }

            try {
                authRef.current?.unwatch(channelName);
                await socket.closeChannel(channelName);
                console.log(`Gracefully closed channel "${channelName}".`);
            } catch (err) {
                console.warn(`Error while closing channel "${channelName}":`, err);
            }
        },
        [socket]
    );

    /**
     * Forcefully kills a specific channel immediately.
     * @param {string} channelName - The name of the channel to kill.
     */
    const killChannel = useCallback(
        async (channelName) => {
            if (!socket) {
                console.warn('Socket not initialized.');
                return;
            }

            try {
                authRef.current?.unwatch(channelName);
                await socket.killChannel(channelName);
                console.log(`Forcefully killed channel "${channelName}".`);
            } catch (err) {
                console.warn(`Error while killing channel "${channelName}":`, err);
            }
        },
        [socket]
    );

    /**
     * Closes all channels gracefully.
     */
    const closeAllChannels = useCallback(async () => {
        if (!socket) {
            console.warn('Socket not initialized.');
            return;
        }

        try {
            authRef.current?.unwatchAll();
            await socket.closeAllChannels();
            console.log('Gracefully closed all channels.');
        } catch (err) {
            console.warn('Error while closing all channels:', err);
        }
    }, [socket]);

    /**
     * Forcefully kills all channels immediately.
     */
    const killAllChannels = useCallback(async () => {
        if (!socket) {
            console.warn('Socket not initialized.');
            return;
        }

        try {
            authRef.current?.unwatchAll();
            await socket.killAllChannels();
            console.log('Forcefully killed all channels.');
        } catch (err) {
            console.warn('Error while killing all channels:', err);
        }
    }, [socket]);

    return (
        <SocketClusterContext.Provider
            value={{
                socket,
                isConnected,
                error,
                subscribeChannel,
                closeChannel,
                killChannel,
                closeAllChannels,
                killAllChannels,
            }}
        >
            {children}
        </SocketClusterContext.Provider>
    );
};

/**
 * Custom hook to access the SocketClusterContext.
 * @returns {Object} The socket context value.
 */
export const useSocketCluster = () => {
    return useContext(SocketClusterContext);
};
