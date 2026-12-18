import {signalNationalOnline} from './session-revocation-lifecycle';
/**
 * SmaytaGo: la cuenta de Smayta del conductor dentro de la app.
 *
 * Es la misma cuenta que en smayta.es (correo y contraseña): con ella el
 * conductor se da de alta, sube sus documentos y su verificación de identidad,
 * y ve su saldo y su cartera. Usa la API de tienda de Smayta (`/store/...`),
 * igual que la tienda web y la app de compradores:
 * - `/auth/customer/emailpass` (entrar) y `/auth/customer/emailpass/register` + `/store/customers` (crear cuenta).
 * - `/store/transporte/transportista` (alta), `/documentos`, `/saldo` y `/efectivo`.
 * - `/store/identidad` (documento y selfie).
 * - `/store/cartera` (cartera única; si el servidor aún no la tiene, la app usa `/saldo`).
 * - `/store/transporte/transportista/vehiculo` (revisión antes de salir y mantenimiento).
 * - `/store/sesion-web` (pase para abrir la web ya con la cuenta, p. ej. para recargar la cartera).
 * - `/store/chat-smayta` (mensajes que Smayta abre con el conductor; solo los contesta).
 *
 * La clave publicable de Smayta es pública (la misma que la tienda web).
 * El token de la sesión se guarda en el móvil y no sale de él.
 */
import { config } from './index';
import { apiForCountry, verifyApiCountry } from './smayta-country';
import { getString, remove } from './storage';
import type {createSecureGoSession} from './smayta-secure-session';
import { getLocale } from './localize';

const TOKEN_KEY = '_smayta_token';

export class SmaytaApiError extends Error {
    constructor(
        public status: number,
        message: string,
        public code?: string
    ) {
        super(message);
    }
}

export const smaytaApiUrl = () => apiForCountry(config);
export const smaytaWebUrl = () => String(config('SMAYTA_WEB_URL', '')).replace(/\/+$/, '');
const publishableKey = () => String(config('SMAYTA_PUBLISHABLE_KEY', ''));

let activeSession:ReturnType<typeof createSecureGoSession>|null=null;
const session=()=>activeSession??=require('./smayta-secure-session').createSecureGoSession(config,{read:()=>getString(TOKEN_KEY)||null,remove:()=>remove(TOKEN_KEY)},(path:string,body:unknown,token?:string)=>request(path,{method:'POST',body,token:token??null}));
export const getSmaytaToken = ():string|null => activeSession?.peek()??null;
export const getSmaytaSessionRevision = ():number => activeSession?.revision()??0;
export const setSmaytaToken = (token:string) => session().primary({token});
export const clearSmaytaToken = () => session().logout();

type RequestInit = { method?: string; requireAuthentication?: boolean; body?: unknown; form?: FormData; token?: string | null; redirect?: 'error'; headers?: Record<string, string> };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const revision=getSmaytaSessionRevision();
    await verifyApiCountry(config);
    const token=init.token!==undefined?init.token:await session().access();
    if(init.token===undefined&&revision!==getSmaytaSessionRevision())throw new SmaytaApiError(409,'session_changed');
    if(init.requireAuthentication&&!token)throw new SmaytaApiError(401,'cargo_photo_account');
    if(init.token===undefined&&!token&&!['GET','HEAD'].includes(init.method??'GET'))throw new SmaytaApiError(401,'session_expired');
    const headers: Record<string, string> = {
        'x-publishable-api-key': publishableKey(),
        'accept-language': getLocale(),
        ...(init.headers ?? {}),
    };
    if (token) headers.authorization = `Bearer ${token}`;
    if (init.body !== undefined) headers['content-type'] = 'application/json';

    const timed=path.startsWith('/auth/')||path==='/store/entrar-social/canjear';
    const controller=timed?new AbortController():null;
    const timeout=controller?setTimeout(()=>controller.abort(),15000):null;
    let response:Response,text:string;
    try{
        response=await fetch(`${smaytaApiUrl()}${path}`,{method:init.method??'GET',headers,credentials:'omit',redirect:'error',signal:controller?.signal,body:init.form??(init.body!==undefined?JSON.stringify(init.body):undefined)});
        text=await response.text();
        const selected=String(config('DEFAULT_COUNTRY','')).toLowerCase();
        if(response.ok&&!path.startsWith('/auth/app-sessions/')&&(selected==='es'||selected==='dz'))signalNationalOnline(selected);
    }catch{throw new SmaytaApiError(0,'network');}
    finally{if(timeout!==null)clearTimeout(timeout);}
    let json: any = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        json = null;
    }
    if(init.token===undefined&&revision!==getSmaytaSessionRevision())throw new SmaytaApiError(409,'session_changed');
    if (!response.ok) {
        if (response.status === 401 && token && init.token === undefined && revision===getSmaytaSessionRevision()) await clearSmaytaToken();
        throw new SmaytaApiError(response.status, json?.message || `HTTP ${response.status}`, typeof json?.code === 'string' ? json.code : undefined);
    }
    return json as T;
}

/** No consume enlaces de Fleetbase: pide la imagen al servidor nacional con la cuenta del conductor. */
export async function loadPrivateCargoPhoto(tripId: string): Promise<string> {
    if (!/^viaje_[a-zA-Z0-9_-]{1,94}$/.test(tripId)) throw new SmaytaApiError(404, 'cargo_photo_unavailable');
    const revision = getSmaytaSessionRevision(), origin = smaytaApiUrl();
    const response = await request<{ jpeg?: unknown }>('/store/transporte/viajes/' + tripId + '/foto-carga', { requireAuthentication: true });
    if (getSmaytaSessionRevision() !== revision || smaytaApiUrl() !== origin || typeof response?.jpeg !== 'string' || response.jpeg.length > 690000 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(response.jpeg)) {
        throw new SmaytaApiError(404, 'cargo_photo_unavailable');
    }
    return 'data:image/jpeg;base64,' + response.jpeg;
}

// Tipos de la API de Smayta (packages/api/src/workflows/transporte/alta.ts, saldo.ts, efectivo.ts e identidad).
export type VehicleKind = 'bicycle' | 'scooter' | 'motorbike' | 'car' | 'van' | 'truck';
export type DocumentKind = 'alta_fiscal' | 'driving_license' | 'vehicle_insurance' | 'goods_insurance' | 'community_license' | 'driver_card' | 'transport_license' | 'social_security';
export type IdentityState = 'approved' | 'pending' | 'rejected' | 'expired' | 'missing';

export type DriverDocument = {
    id: string;
    kind: DocumentKind;
    filename: string;
    expires_at: string | null;
    status: 'pending' | 'approved' | 'rejected' | 'replaced';
    review_note: string | null;
    created_at: string;
};

export type AccountContacts = { activo: boolean; telefono: string | null; confirmado: boolean; correo: { email: string | null; confirmado: boolean } };
export type ContactDestination = { canal: 'correo' } | { telefono: string; pais: 'es' | 'dz' };

export type DriverBankAccount = {
    id: string; alias: string | null; banco_nombre: string; numero: string; titular: string; moneda: string;
    estado: 'codigo' | 'justificante' | 'revision' | 'verificada' | 'rechazada';
    liquidar: boolean; liquidar_desde: string | null; motivo: string | null;
};
export type DriverBankAccounts = { pais: 'es' | 'dz'; titular: string; espera_horas: number; cuentas: DriverBankAccount[] };
const driverBankPath = '/store/transporte/transportista/cuentas-bancarias';

export type MiTransportista = {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    country: string;
    vehicle_kind: VehicleKind | null;
    vehicle_plate: string | null;
    /** Cómo trabaja (servidores antiguos no lo mandan). */
    work_profile?: string | null;
    legal_name: string | null;
    tax_id: string | null;
    address_line: string | null;
    postal_code: string | null;
    city: string | null;
    province: string | null;
    holder_name: string | null;
    iban_hint: string | null;
    status: 'pending' | 'active' | 'suspended';
    driver_app: boolean;
    required_documents: DocumentKind[];
    missing_documents: DocumentKind[];
    missing: string[];
    /** Faltan los datos de cobro, pero su cuenta bancaria ya espera a que Smayta la revise. */
    payout_in_review?: boolean;
    /** Reparto con flota: la flota que pidió y la suya cuando Smayta lo confirma (servidores antiguos no lo mandan). */
    fleet?: { profile: boolean; requested: Fleet | null; joined: Fleet | null };
    documents: DriverDocument[];
    /** Fotos del vehículo (la primera la ve el cliente con la matrícula); servidores antiguos no la mandan. */
    vehicle_photos?: { id: string; url: string }[];
    identity: IdentityState;
    identity_required: boolean;
    /** Puntos de 0 a 100 para el reparto (servidores antiguos no los mandan). */
    score?: DriverScore;
};

/** Puntos del transportista: valoraciones, puntualidad y aceptación (de 0 a 1), últimos 6 meses. */
export type DriverScore = {
    score: number;
    rating_avg: number | null;
    ratings: number;
    punctuality: number | null;
    acceptance: number | null;
    delivered: number;
    is_new: boolean;
    at: string | null;
};

/** Una flota (empresa de transporte de Smayta) a la que puede unirse el repartidor. */
export type Fleet = { id: string; name: string; city: string | null; phone: string | null; email: string | null };

export type TransportistaInput = Partial<{
    name: string;
    phone: string;
    email: string;
    country: 'ES' | 'DZ';
    vehicle_kind: VehicleKind;
    vehicle_plate: string | null;
    work_profile: string;
    legal_name: string | null;
    tax_id: string | null;
    address_line: string | null;
    postal_code: string | null;
    city: string | null;
    province: string | null;
    holder_name: string | null;
    iban: string | null;
    fleet_request_id: string | null;
    accept_conditions: true;
}>;

export type DriverBalance = { currency_code: string; trips: number; earned: number; moved: number; charges: number; available: number; waiting_cash: number };
export type DriverPayout = {
    id: string;
    period: string;
    currency_code: string;
    trips: number;
    net: number;
    wallet: number;
    charges: number;
    transfer: number;
    status: 'pending' | 'paid';
    paid_at: string | null;
};
export type MyEarnings = { empresa: boolean; wallet_currency: string; wallet_enabled: boolean; balances: DriverBalance[]; payouts: DriverPayout[] };

export type CashDeposit = {
    id: string;
    reference: string;
    status: string;
    currency_code: string;
    amount: number;
    trips: number;
    created_at: string;
    receipt_uploaded_at: string | null;
    confirmed_at: string | null;
    note: string | null;
};
export type CashAccount = { name: string; bank_name: string | null; iban: string; holder: string };
export type MyCash = { blocked: boolean; blocked_at: string | null; deposits: CashDeposit[]; accounts: Record<string, CashAccount[]> };

export type WalletMovement = { id: string; type: string; amount: number; created_at: string; source?: 'driver_earnings' | 'transport' | null };
export type Cartera = {
    wallet: {
        enabled: boolean;
        number?: string;
        number_formatted?: string;
        state?: string;
        balance: number;
        currency_code: string;
        expires_at?: string | null;
        movements: WalletMovement[];
    } | null;
    can?: { redeem?: boolean; topup_online?: boolean; topup_in_store?: boolean; pay_transport?: boolean };
    topup_methods?: string[];
    driver: MyEarnings | null;
};

export type IdentityView = {
    required: boolean;
    state: IdentityState;
    last: { status: string; country: string; document_type: string; submitted_at: string; reject_reason: string | null; review_note: string | null } | null;
    /** Lo que además acepta el servidor con el envío (`capture`, `portrait`, `signature`); los antiguos no lo mandan. */
    accepts?: string[];
};

/** Lo que ha comprobado la app durante la captura guiada (se ve en el panel de Smayta). */
export type IdentityCaptureReport = {
    source: 'app';
    liveness: 'passed' | 'failed' | 'skipped';
    directions: string[];
    tilt: 'done' | 'incomplete' | 'skipped';
    card_access_number?: string | null;
    permit_class?: string | null;
};

// Revisión del vehículo antes de salir y mantenimiento (docs/transporte-vehiculo.md del repo de Smayta).
export type CheckItem = 'brakes' | 'lights' | 'tires' | 'chain' | 'battery' | 'mirrors' | 'fluids' | 'body' | 'documents' | 'cargo';
export type CheckStatus = 'ok' | 'warning' | 'unfit';
export type MaintenanceKind = 'oil' | 'inspection' | 'tires' | 'brakes' | 'service' | 'battery' | 'repair' | 'other';
export type VehicleCheck = { id: string; created_at: string; km: number | null; items: Partial<Record<CheckItem, boolean>>; failed: CheckItem[]; status: CheckStatus; note: string | null };
export type VehicleMaintenance = {
    id: string;
    kind: MaintenanceKind;
    done_on: string;
    km: number | null;
    cost: number | null;
    currency_code: string | null;
    workshop: string | null;
    note: string | null;
    next_on: string | null;
    next_km: number | null;
};
export type MaintenanceDue = { id: string; kind: MaintenanceKind; state: 'overdue' | 'soon'; next_on: string | null; next_km: number | null };
export type MyVehicle = {
    vehicle_kind: VehicleKind | null;
    vehicle_plate: string | null;
    has_odometer: boolean;
    checklist: CheckItem[];
    critical: CheckItem[];
    today: string;
    currency_code: string;
    current_km: number | null;
    last_check: VehicleCheck | null;
    checked_today: boolean;
    checks: VehicleCheck[];
    maintenance: VehicleMaintenance[];
    due: MaintenanceDue[];
    alert: 'unfit' | 'maintenance_overdue' | null;
};
export type MaintenanceInput = {
    kind: MaintenanceKind;
    done_on: string;
    km?: number | null;
    cost?: number | null;
    workshop?: string | null;
    note?: string | null;
    next_on?: string | null;
    next_km?: number | null;
};

export type PhotoFile = { uri: string; name: string; type: string };

export const smayta = {
    async login(email: string, password: string): Promise<void> {
        const attempt=session().beginPrimary();
        const payload = await request<{ token:string;app_session_enrollment?:string }>('/auth/customer/emailpass', { method: 'POST', body: { email: email.trim(), password }, token: null });
        await session().primary(payload,attempt);
    },

    /** Botones de «Continuar con Google/Apple/Facebook» que tiene encendidos el servidor del país. */
    async socialProviders(): Promise<string[]> {
        const r = await request<{ proveedores?: string[] }>('/store/entrar-social/proveedores', { token: null });
        return Array.isArray(r?.proveedores) ? r.proveedores : [];
    },

    /** Cambia el código de la vuelta (con el verificador PKCE) por la sesión de la cuenta Smayta. */
    async socialExchange(codigo: string, verificador: string): Promise<void> {
        const attempt=session().beginPrimary();
        const payload = await request<{token:string;app_session_enrollment?:string}>('/store/entrar-social/canjear', { method: 'POST', body: { codigo, verificador }, token: null });
        if (!payload.token) throw new SmaytaApiError(400, 'fallo');
        await session().primary(payload,attempt);
    },

    /** ¿Tiene que aceptar la política de datos? (Argelia, ley 18-07; docs/privacidad.md de Smayta). */
    async privacyStatus(): Promise<{ country: 'es' | 'dz'; version: string; pendiente: boolean }> {
        return request('/store/privacidad');
    },

    /** Acepta la política (al entrar con Google, Facebook… o si cambió la versión). */
    async acceptPrivacy(version: string): Promise<{ pendiente: boolean }> {
        return request('/store/privacidad/aceptar', { method: 'POST', body: { version, source: 'transporte' } });
    },

    /** Crea la cuenta de Smayta (la misma que en la web) y entra con ella. */
    async register(input: { email: string; password: string; first_name: string; last_name: string; phone: string; privacy?: boolean }): Promise<void> {
        const email = input.email.trim();
        // Medusa contesta 401 cuando el correo ya tiene cuenta: no es una sesión caducada.
        const { token } = await request<{ token: string }>('/auth/customer/emailpass/register', { method: 'POST', body: { email, password: input.password }, token: null }).catch((err) => {
            if (err instanceof SmaytaApiError && err.status === 401) throw new SmaytaApiError(409, 'email_taken', 'email_taken');
            throw err;
        });
        await request('/store/customers', {
            method: 'POST',
            // El idioma de la app: el correo de bienvenida de Smayta sale en él.
            body: { email, first_name: input.first_name.trim(), last_name: input.last_name.trim(), phone: input.phone.trim(), metadata: { language: getLocale() } },
            token,
            // Casilla de la política de datos (obligatoria en Argelia, ley 18-07): el servidor guarda fecha y versión.
            headers: { 'x-smayta-origen': 'transporte', ...(input.privacy ? { 'x-smayta-privacidad': 'acepto' } : {}) },
        });
        await this.login(email, input.password);
    },

    resume:async()=>{await session().resume();},
    restore:async()=>{await session().restore();},

    logout:clearSmaytaToken,

    async me(): Promise<{ id: string; email: string; first_name: string | null; last_name: string | null; phone: string | null }> {
        const { customer } = await request<{ customer: any }>('/store/customers/me?fields=id,email,first_name,last_name,phone');
        return customer;
    },

    async accountContacts(): Promise<AccountContacts> {
        return request('/store/sms/cuenta', { requireAuthentication: true });
    },

    async sendContactCode(destination: ContactDestination): Promise<void> {
        await request('/store/sms/codigo', {
            method: 'POST', requireAuthentication: true,
            body: { ...destination, idioma: getLocale() },
        });
    },

    async confirmContact(destination: ContactDestination, code: string): Promise<{ confirmado: boolean }> {
        return request('/store/sms/verificar', {
            method: 'POST', requireAuthentication: true, body: { ...destination, codigo: code },
        });
    },

    async driverBankAccounts(): Promise<DriverBankAccounts> {
        return request(driverBankPath, { requireAuthentication: true });
    },

    async addDriverBankAccount(numero: string, alias: string): Promise<void> {
        await request(driverBankPath, { method: 'POST', requireAuthentication: true, body: { numero, alias: alias || null } });
    },

    async driverBankCode(id: string, code?: string): Promise<void> {
        const path = driverBankPath + '/' + encodeURIComponent(id) + (code ? '/confirmar' : '/codigo');
        await request(path, { method: 'POST', requireAuthentication: true, ...(code ? { body: { codigo: code } } : {}) });
    },

    async uploadDriverBankProof(id: string, file: PhotoFile): Promise<void> {
        const form = new FormData();
        form.append('archivo', file as unknown as Blob);
        await request(driverBankPath + '/' + encodeURIComponent(id) + '/justificante', {
            method: 'POST', requireAuthentication: true, form,
        });
    },

    async selectDriverBankAccount(id: string): Promise<void> {
        await request(driverBankPath + '/' + encodeURIComponent(id), {
            method: 'POST', requireAuthentication: true, body: { liquidar: true },
        });
    },

    async transportista(): Promise<MiTransportista | null> {
        const { transportista } = await request<{ transportista: MiTransportista | null }>('/store/transporte/transportista');
        return transportista;
    },

    /** Flotas de su país a las que puede unirse (reparto con flota). */
    async fleets(): Promise<Fleet[]> {
        const { flotas } = await request<{ flotas: Fleet[] }>('/store/transporte/flotas');
        return flotas;
    },

    async saveTransportista(input: TransportistaInput): Promise<MiTransportista> {
        const { transportista } = await request<{ transportista: MiTransportista }>('/store/transporte/transportista', { method: 'POST', body: input });
        return transportista;
    },

    async uploadDocument(kind: DocumentKind, file: PhotoFile, expiresAt: string | null, csvCode?: string): Promise<MiTransportista> {
        const form = new FormData();
        form.append('file', file as any);
        form.append('kind', kind);
        if (expiresAt) form.append('expires_at', expiresAt);
        if (csvCode) form.append('csv_code', csvCode);
        const { transportista } = await request<{ transportista: MiTransportista }>('/store/transporte/transportista/documentos', { method: 'POST', form });
        return transportista;
    },

    async addVehiclePhoto(file: PhotoFile): Promise<MiTransportista> {
        const form = new FormData();
        form.append('file', file as any);
        const { transportista } = await request<{ transportista: MiTransportista }>('/store/transporte/transportista/vehiculo/fotos', { method: 'POST', form });
        return transportista;
    },

    async removeVehiclePhoto(photoId: string): Promise<MiTransportista> {
        const { transportista } = await request<{ transportista: MiTransportista }>(`/store/transporte/transportista/vehiculo/fotos/${encodeURIComponent(photoId)}`, { method: 'DELETE' });
        return transportista;
    },

    async identity(): Promise<IdentityView> {
        const { identity } = await request<{ identity: IdentityView }>('/store/identidad');
        return identity;
    },

    async submitIdentity(input: {
        country: string; document_type: string; nin?: string | null; front: PhotoFile; back: PhotoFile | null; selfie: PhotoFile;
        /** Solo si el servidor lo acepta (`IdentityView.accepts`). */
        capture?: IdentityCaptureReport; portrait?: PhotoFile; signature?: PhotoFile;
    }): Promise<IdentityView> {
        const form = new FormData();
        form.append('country', input.country);
        form.append('document_type', input.document_type);
        form.append('consent', 'true');
        // Argelia: el NIN (18 cifras del anverso de la CNI), que no va en la MRZ.
        if (input.nin) form.append('nin', input.nin);
        form.append('front', input.front as any);
        if (input.back) form.append('back', input.back as any);
        form.append('selfie', input.selfie as any);
        if (input.capture) form.append('capture', JSON.stringify(input.capture));
        if (input.portrait) form.append('portrait', input.portrait as any);
        if (input.signature) form.append('signature', input.signature as any);
        const { identity } = await request<{ identity: IdentityView }>('/store/identidad', { method: 'POST', form });
        return identity;
    },

    async vehicle(): Promise<MyVehicle> {
        const { vehiculo } = await request<{ vehiculo: MyVehicle }>('/store/transporte/transportista/vehiculo');
        return vehiculo;
    },
    async saveCheck(input: { items: Partial<Record<CheckItem, boolean>>; km?: number | null; note?: string | null }): Promise<MyVehicle> {
        const { vehiculo } = await request<{ vehiculo: MyVehicle }>('/store/transporte/transportista/vehiculo/revisiones', { method: 'POST', body: input });
        return vehiculo;
    },
    async saveMaintenance(input: MaintenanceInput): Promise<MyVehicle> {
        const { vehiculo } = await request<{ vehiculo: MyVehicle }>('/store/transporte/transportista/vehiculo/mantenimiento', { method: 'POST', body: input });
        return vehiculo;
    },
    async deleteMaintenance(id: string): Promise<MyVehicle> {
        const { vehiculo } = await request<{ vehiculo: MyVehicle }>(`/store/transporte/transportista/vehiculo/mantenimiento/${encodeURIComponent(id)}`, { method: 'DELETE' });
        return vehiculo;
    },
    /** Cartera y ganancias juntas; con un servidor sin `/store/cartera`, solo las ganancias. */
    async cartera(): Promise<Cartera> {
        try {
            return await request<Cartera>('/store/cartera');
        } catch (err) {
            if (!(err instanceof SmaytaApiError) || err.status !== 404) throw err;
            const { saldo } = await request<{ saldo: MyEarnings | null }>('/store/transporte/transportista/saldo');
            return { wallet: null, driver: saldo };
        }
    },

    /** Pasa lo ganado (todo, o `amount`) a la cartera de Smayta, para gastarlo en compras. */
    async moveToWallet(amount: number | null = null): Promise<MyEarnings> {
        const { saldo } = await request<{ saldo: MyEarnings }>('/store/transporte/transportista/saldo', { method: 'POST', body: amount ? { amount } : {} });
        return saldo;
    },

    async efectivo(): Promise<MyCash | null> {
        const { efectivo } = await request<{ efectivo: MyCash | null }>('/store/transporte/transportista/efectivo');
        return efectivo;
    },

    async uploadCashReceipt(depositId: string, file: PhotoFile): Promise<void> {
        const form = new FormData();
        form.append('file', file as any);
        await request(`/store/transporte/transportista/efectivo/${encodeURIComponent(depositId)}/justificante`, { method: 'POST', form });
    },

    /**
     * Pase de un solo uso (2 minutos) para abrir la web de Smayta con esta
     * misma cuenta, sin volver a escribir la contraseña (docs/cuenta-unica.md
     * en el repo de Smayta).
     */
    async webSession(): Promise<string> {
        const { token } = await request<{ token: string }>('/store/sesion-web', { method: 'POST', body: {} });
        return token;
    },

    /** Canjear una tarjeta regalo en la cartera. */
    async redeemGiftCard(code: string): Promise<void> {
        await request('/store/tarjetas-regalo/mi-saldo/canjear', { method: 'POST', body: { code: code.trim() } });
    },

    /** Mensajes de Smayta (solo Smayta los empieza; el conductor contesta mientras estén abiertos). */
    async smaytaChats(): Promise<{ chats: SmaytaChat[] }> {
        return request('/store/chat-smayta?limit=50');
    },
    async smaytaChatsUnread(): Promise<number> {
        const r = await request<{ conversaciones: number }>('/store/chat-smayta/sin-leer');
        return r.conversaciones;
    },
    async smaytaChat(id: string): Promise<SmaytaChatOpen> {
        return request(`/store/chat-smayta/${encodeURIComponent(id)}`);
    },
    async smaytaChatReply(id: string, texto: string): Promise<SmaytaChatOpen> {
        return request(`/store/chat-smayta/${encodeURIComponent(id)}/mensajes`, { method: 'POST', body: { texto } });
    },
};

// Mensajes de Smayta (docs/chat-smayta.md en el repo de Smayta).
export type SmaytaChat = { id: string; asunto: string; estado: 'abierta' | 'cerrada'; ultimo_at: string; sin_leer: number };
export type SmaytaChatMessage = {
    id: string;
    de: 'smayta' | 'ellos' | 'sistema';
    nombre: string | null;
    mio: boolean;
    texto: string;
    created_at: string;
    adjuntos: { id: string; name: string; mime: string; size: number }[];
};
export type SmaytaChatOpen = { chat: SmaytaChat; mensajes: SmaytaChatMessage[]; mas?: boolean };

/** País de la web de Smayta (es o dz), el de la app. */
export const smaytaWebCountry = () => (String(config('DEFAULT_COUNTRY', 'ES')).toUpperCase() === 'DZ' ? 'dz' : 'es');

/**
 * Abre la web de Smayta ya con la cuenta de la app: la web enseña la cuenta y,
 * al pulsar «Continuar», lleva al destino (la cartera para recargarla). Si el
 * servidor aún no da pases, abre la página de siempre y la web pide entrar.
 */
export async function smaytaWebSignedInUrl(destino: 'cartera' | 'transporte' | 'transportista', fallbackPath: string): Promise<string> {
    const base = `${smaytaWebUrl()}/${smaytaWebCountry()}`;
    try {
        const token = await smayta.webSession();
        return `${base}/app/entrar?t=${encodeURIComponent(token)}&a=${destino}`;
    } catch {
        return `${base}${fallbackPath}`;
    }
}
