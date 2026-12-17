// SPDX-License-Identifier: AGPL-3.0-or-later
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Lee una referencia para el almacén local; NO autentica ni valida la firma del JWT. Sin atob/Buffer nativos. */
export function managedSessionId(token:unknown):string|null{
 if(typeof token!=='string'||token.length>16000)return null;
 const parts=token.split('.');if(parts.length!==3||!parts[1]||parts[1].length%4===1)return null;
 let bits=0,buffer=0,encoded='';
 for(const char of parts[1]){
  const n=alphabet.indexOf(char);if(n<0)return null;
  buffer=(buffer<<6)|n;bits+=6;
  if(bits>=8){bits-=8;const byte=(buffer>>>bits)&255;encoded+='%'+byte.toString(16).padStart(2,'0');buffer&=(1<<bits)-1;}
 }
 if(buffer!==0)return null;
 try{
  const value=JSON.parse(decodeURIComponent(encoded));
  const sid=value?.app_metadata?.smayta_app_session;
  return typeof sid==='string'&&/^appses_[a-f0-9]{64}$/.test(sid)?sid:null;
 }catch{return null;}
}
