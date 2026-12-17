// SPDX-License-Identifier: AGPL-3.0-or-later
import React,{useEffect} from 'react';
import {AppState} from 'react-native';
import {config} from '../utils';
import {smayta} from '../utils/smayta-api';
import {watchSessionRevocation} from '../utils/session-revocation-lifecycle';
/** Solo después de elegir país; no monta el SDK ni abre una sesión de conductor. */
export default function SmaytaSessionLifecycle(){
 useEffect(()=>{
  const country=String(config('DEFAULT_COUNTRY','')).toLowerCase();if(country!=='es'&&country!=='dz')return;
  return watchSessionRevocation({country,resume:()=>smayta.resume(),subscribeActive:listener=>{const subscription=AppState.addEventListener('change',state=>{if(state==='active')listener()});return()=>subscription.remove()}});
 },[]);
 return null;
}
