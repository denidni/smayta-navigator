// SPDX-License-Identifier: AGPL-3.0-or-later
type Country='es'|'dz';
const listeners=new Set<(country:Country)=>void>();
/** Solo una respuesta de la API nacional ya seleccionada; no conserva datos de la petición. */
export function signalNationalOnline(country:Country):void {
  for(const listener of listeners)listener(country);
}
/** Reintenta cierres al abrir, volver a primer plano o recibir una respuesta nacional. */
export function watchSessionRevocation(d:{country:Country;resume:()=>Promise<void>;subscribeActive:(listener:()=>void)=>()=>void}):()=>void {
  let stopped=false,flight:Promise<void>|null=null;
  const retry=()=>{
    if(stopped||flight)return;
    flight=Promise.resolve().then(()=>stopped?undefined:d.resume()).catch(()=>{/* Sigue cerrado y conserva el intento pendiente. */}).finally(()=>{flight=null});
  };
  const online=(country:Country)=>{if(country===d.country)retry()};
  listeners.add(online);const unsubscribe=d.subscribeActive(retry);retry();
  return()=>{stopped=true;listeners.delete(online);unsubscribe()};
}
