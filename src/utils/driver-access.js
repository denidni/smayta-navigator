import { apiForCountry, verifyApiCountry } from './smayta-country';
import { driverIssuer } from './driver-session';

export class DriverAccessError extends Error {
    constructor(code,status=0){super(code);this.code=code;this.status=status;}
}
export function driverVerificationCode(value) {
    if (typeof value !== 'string') return null;
    const code = value.replace(/[٠-٩۰-۹]/g, digit => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10));
    return /^[0-9]{6}$/.test(code) ? code : null;
}

export function createDriverAccess(get,fetcher=(...args)=>fetch(...args)){
    const country=()=>String(get('DEFAULT_COUNTRY','')).toLowerCase();
    const check=body=>body&&body.country===country()&&body.currency_code===(country()==='dz'?'dzd':'eur');
    async function request(path,body){
        await verifyApiCountry(get,fetcher);
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
        try{
            const response=await fetcher(apiForCountry(get)+path,{method:body===undefined?'GET':'POST',credentials:'omit',redirect:'error',signal:controller.signal,headers:{accept:'application/json',...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
            let data;try{data=await response.json();}catch{throw new DriverAccessError('SMAYTAGO_ACCESS_FAILED',response.status);}
            if(!response.ok){const code=typeof data?.message==='string'&&/^SMAYTAGO_[A-Z_]+$/.test(data.message)?data.message:'SMAYTAGO_ACCESS_FAILED';throw new DriverAccessError(code,response.status);}
            if(!check(data))throw new DriverAccessError('SMAYTAGO_COUNTRY_INVALID');
            return data;
        }catch(error){if(error instanceof DriverAccessError)throw error;throw new DriverAccessError('SMAYTAGO_ACCESS_FAILED');}
        finally{clearTimeout(timeout);}
    }
    async function ready(){
        const data=await request('/transporte-app/pais'),issuer=driverIssuer(get);
        return Boolean(issuer&&data.enabled===true&&data.fleetbase_url===issuer.fleetbase);
    }
    return {
        ready,
        async start(phone){
            if(!await ready())throw new DriverAccessError('SMAYTAGO_LOGIN_UNAVAILABLE');
            const data=await request('/transporte-app/iniciar',{phone});
            if(data.fleetbase_url!==driverIssuer(get)?.fleetbase||!/^gologin_[a-f0-9]{64}$/.test(data.challenge_id))throw new DriverAccessError('SMAYTAGO_SESSION_INVALID');
            return data;
        },
        async verify(challenge_id,value){
            const code = driverVerificationCode(value);
            if (!code) throw new DriverAccessError('SMAYTAGO_CODE_INVALID');
            if(!await ready())throw new DriverAccessError('SMAYTAGO_LOGIN_UNAVAILABLE');
            return request('/transporte-app/verificar',{challenge_id,code});
        },
    };
}
