import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { AuthContext } from './AuthContext';
import { config } from '../utils';
import { translate } from '../utils/localize';
import { set, setString, remove } from '../utils/storage';
import { createDriverAccess } from '../utils/driver-access';
import { persistDriverSession } from '../utils/driver-session';
import BackgroundLocation from '../utils/background-location';
import BackgroundFetch from 'react-native-background-fetch';

export function GuestAuthProvider({children}:{children:ReactNode}){
    const access=useMemo(()=>createDriverAccess(config),[]);
    const [accessReady,setReady]=useState(false),[accessLoading,setLoading]=useState(true),[phone,setPhone]=useState(''),[challenge,setChallenge]=useState<string|null>(null);
    const [isSendingCode,setSending]=useState(false),[isVerifyingCode,setVerifying]=useState(false);
    const sending=useRef(false),verifying=useRef(false);
    useEffect(()=>{
        let mounted=true;
        // Salir de una sesión no descarta las colas GPS ligadas a su conductor.
        void BackgroundLocation.stop().catch(()=>undefined);void BackgroundFetch.stop().catch(()=>undefined);
        const refresh=async()=>{setLoading(true);try{const ready=await access.ready();if(mounted)setReady(ready);}catch{if(mounted)setReady(false);}finally{if(mounted)setLoading(false);}};
        void refresh();const listener=AppState.addEventListener('change',state=>{if(state==='active')void refresh();});
        return()=>{mounted=false;listener.remove();};
    },[access]);
    const friendly=(error:any)=>new Error(translate(error?.code==='SMAYTAGO_LOGIN_RATE'?'GoAccess.waitBeforeRetry':error?.code==='SMAYTAGO_CODE_INVALID'?'GoAccess.invalidCode':error?.code==='SMAYTAGO_LOGIN_UNAVAILABLE'?'GoAccess.unavailable':'GoAccess.requestFailed'));
    const login=async(value:string)=>{
        if(sending.current)return;sending.current=true;setSending(true);setChallenge(null);
        try{const result=await access.start(value);setPhone(value);setChallenge(result.challenge_id);}catch(error){throw friendly(error);}finally{sending.current=false;setSending(false);}
    };
    const verifyCode=async(code:string)=>{
        if(verifying.current)return;
        if(!challenge)throw new Error(translate('GoAccess.invalidCode'));
        verifying.current=true;setVerifying(true);
        try{const result=await access.verify(challenge,code);persistDriverSession({set:(key,value)=>typeof value==='string'?setString(key,value):set(key,value),remove},result,config);}
        catch(error){throw friendly(error);}finally{verifying.current=false;setVerifying(false);}
    };
    const value={driver:null,isAuthenticated:false,isNotAuthenticated:true,managedCountry:true,accessReady,accessLoading,phone,loginMethod:'code',isSendingCode,isVerifyingCode,login,verifyCode};
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
