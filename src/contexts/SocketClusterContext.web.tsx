import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import socketClusterClient from 'socketcluster-client';
import { useConfig } from './ConfigContext';
import useStorage from '../hooks/use-storage';
import { createSocketAuth, subscribeWithRetry } from '../utils/socket-auth';

const SocketClusterContext = createContext(null);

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

        // Listen for socket events using async iterators
        (async () => {
            try {
                for await (let event of scSocket.listener('connect')) {
                    setIsConnected(true);
                    console.log('Socket connected.');
                }
            } catch (err) {
                console.warn('Error in connect listener:', err);
            }
        })();

        (async () => {
            try {
                for await (let event of scSocket.listener('disconnect')) {
                    setIsConnected(false);
                    console.log('Socket disconnected.');
                }
            } catch (err) {
                console.warn('Error in disconnect listener:', err);
            }
        })();

        (async () => {
            try {
                for await (let err of scSocket.listener('error')) {
                    setError(err);
                    console.warn('Socket error:', err);
                }
            } catch (err) {
                console.warn('Error in error listener:', err);
            }
        })();

        setSocket(scSocket);

        return () => {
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
     * Subscribes to a channel and listens for its events using async iterators.
     * Returns the channel if successful.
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

                // Optionally, listen for channel messages.
                (async () => {
                    try {
                        for await (let data of channel) {
                            console.log(`Channel "${channelName}" message:`, data);
                            // Process the data or dispatch an event here.
                        }
                    } catch (err) {
                        console.warn(`Error in channel "${channelName}" listener:`, err);
                    }
                })();

                return channel;
            } catch (err) {
                console.warn(`Failed to subscribe to channel "${channelName}":`, err);
                return null;
            }
        },
        [socket]
    );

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

export const useSocketCluster = () => useContext(SocketClusterContext);
export default SocketClusterProvider;
