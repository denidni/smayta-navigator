import { isDriverSessionToken } from './driver-session';

/** Solo se construye con la sesión individual; nunca con una clave de organización. */
export function createDriverClient(token,host,SDK,{currentToken,onUnauthorized,message=()=> 'Request failed'}={}){
    if(!isDriverSessionToken(token)||!host)throw Error('SMAYTAGO_SESSION_REQUIRED');
    const client=new SDK(token,{host}),adapter=client.getAdapter();
    for(const verb of ['get','post','patch','put','delete']){
        if(typeof adapter[verb]!=='function')continue;
        const request=adapter[verb].bind(adapter);
        adapter[verb]=async(...args)=>{
            try{return await request(...args);}catch(error){
                const status=Number(error?.response?.status??error?.status??0);
                if(status===401&&currentToken?.()===token)onUnauthorized?.();
                // El error del SDK puede contener Authorization en su configuración.
                throw Object.assign(new Error(message()),{status,response:{status}});
            }
        };
    }
    return client;
}
