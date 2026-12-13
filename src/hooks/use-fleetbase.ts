import { useMemo, useCallback } from 'react';
import Fleetbase from '@fleetbase/sdk';
import { useConfig } from '../contexts/ConfigContext';
import useStorage, { storage, remove } from './use-storage';
import { DRIVER_ISSUER_KEY, driverIssuer, isDriverSessionToken } from '../utils/driver-session';
import { createDriverClient } from '../utils/driver-client';
import { config } from '../utils';
import { translate } from '../utils/localize';

const useFleetbase=()=>{
    const {resolveConnectionConfig}=useConfig();
    const [authToken]=useStorage<string>('_driver_token');
    const host=resolveConnectionConfig('FLEETBASE_HOST');
    const result=useMemo(()=>{
        if(!isDriverSessionToken(authToken)||!driverIssuer(config))return {fleetbase:null,error:null};
        try{
            const fleetbase=createDriverClient(authToken,host,Fleetbase,{
                currentToken:()=>storage.getString('_driver_token'),
                onUnauthorized:()=>{remove('_driver_token');remove('driver');remove('organizations');remove(DRIVER_ISSUER_KEY);},
                message:()=>translate('GoAccess.requestFailed'),
            });
            return {fleetbase,error:null};
        }catch{return {fleetbase:null,error:new Error('SMAYTAGO_SESSION_REQUIRED')};}
    },[authToken,host]);
    const adapter=useMemo(()=>result.fleetbase?.getAdapter()??null,[result.fleetbase]);
    const hasFleetbaseConfig=useCallback(()=>Boolean(result.fleetbase),[result.fleetbase]);
    return useMemo(()=>({...result,adapter,hasFleetbaseConfig}),[result,adapter,hasFleetbaseConfig]);
};
export default useFleetbase;
