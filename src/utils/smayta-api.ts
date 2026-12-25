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
import { apiForCountry } from './smayta-country';
import { getString, setString, remove } from './storage';
import { getLocale } from './localize';
import type { TripPosition } from './smayta-trip';
import type { OfferRoute } from './offer-route';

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
export const smaytaWebUrl = () => String(config('SMAYTA_WEB_URL', 'https://tienda.2-29-220-121.sslip.io')).replace(/\/+$/, '');
const publishableKey = () => String(config('SMAYTA_PUBLISHABLE_KEY', ''));

export const getSmaytaToken = (): string | null => getString(TOKEN_KEY) || null;
export const setSmaytaToken = (token: string) => setString(TOKEN_KEY, token);
export const clearSmaytaToken = () => remove(TOKEN_KEY);

type RequestInit = { method?: string; body?: unknown; form?: FormData; token?: string | null; headers?: Record<string, string> };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = init.token !== undefined ? init.token : getSmaytaToken();
    const headers: Record<string, string> = {
        'x-publishable-api-key': publishableKey(),
        'accept-language': getLocale(),
        ...(init.headers ?? {}),
    };
    if (token) headers.authorization = `Bearer ${token}`;
    if (init.body !== undefined) headers['content-type'] = 'application/json';

    let response: Response;
    try {
        response = await fetch(`${smaytaApiUrl()}${path}`, {
            method: init.method ?? 'GET',
            headers,
            body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
        });
    } catch {
        throw new SmaytaApiError(0, 'network');
    }
    const text = await response.text();
    let json: any = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        json = null;
    }
    if (!response.ok) {
        if (response.status === 401 && token && init.token === undefined) clearSmaytaToken();
        throw new SmaytaApiError(response.status, json?.message || `HTTP ${response.status}`, typeof json?.code === 'string' ? json.code : undefined);
    }
    return json as T;
}

// Tipos de la API de Smayta (packages/api/src/workflows/transporte/alta.ts, saldo.ts, efectivo.ts e identidad).
export type VehicleKind = 'bicycle' | 'scooter' | 'motorbike' | 'car' | 'van' | 'truck';
export type DocumentKind = 'alta_fiscal' | 'driving_license' | 'vehicle_insurance' | 'goods_insurance';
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

export type MiTransportista = {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    country: string;
    vehicle_kind: VehicleKind | null;
    vehicle_plate: string | null;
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

export type TransportistaInput = Partial<{
    name: string;
    phone: string;
    email: string;
    country: 'ES' | 'DZ';
    vehicle_kind: VehicleKind;
    vehicle_plate: string | null;
    legal_name: string | null;
    tax_id: string | null;
    address_line: string | null;
    postal_code: string | null;
    city: string | null;
    province: string | null;
    holder_name: string | null;
    iban: string | null;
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
    /** Quedarse el efectivo y pagar solo la comisión (docs/transporte.md del repo de Smayta). */
    settle?: { commission: number } | null;
};
export type CashAccount = { name: string; bank_name: string | null; iban: string; holder: string };
/** Comisión por adelantado: el saldo del que se descuenta y el mínimo para recibir viajes. */
export type MyPrepaid = { currency_code: string; balance: number; min_balance: number; blocked: boolean };
/** `prepaid` falta si el servidor aún no lo tiene; null si no le toca a este conductor. */
export type MyCash = { blocked: boolean; blocked_at: string | null; deposits: CashDeposit[]; accounts: Record<string, CashAccount[]>; prepaid?: MyPrepaid | null };

export type WalletMovement = {
    id: string;
    type: string;
    amount: number;
    created_at: string;
    source?: 'driver_earnings' | 'transport' | null;
    detail?: 'driver_commission' | 'driver_gift' | null;
};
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

/** Oferta en exclusiva (packages/api/src/workflows/transporte/prioridad.ts, `myPendingOffer`). */
export type MyOffer = { id: string; order_id: string; expires_at: string; seconds_left: number; seconds_total: number; round: number };

/** Un viaje suyo (packages/api/src/workflows/transporte/cancelaciones.ts, `driverTripSummary`). */
export type MyTrip = {
    state: string;
    can_cancel: boolean;
    currency_code: string | null;
    /** null: aún no se ha entregado (o el dinero lo cobra su empresa: `company`). */
    earnings: { price: number; commission: number; net: number } | null;
    company: boolean;
    cash: { collected: number; smayta: number; prepaid: boolean } | null; /** Lo que pagó el cliente y los impuestos que lleva. null: el precio se corrigió y no se puede separar. */
    fare?: { total: number; taxes: number } | null;
    /** Quién paga el viaje: en efectivo, por Smayta o una tienda. */
    payment?: 'cash' | 'online' | 'store';
};

export const CANCEL_REASONS = ['customer_absent', 'customer_asked', 'wrong_goods', 'vehicle', 'too_far', 'safety', 'other'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
export type CancelAnswers = { together: boolean; asked_by: 'driver' | 'customer' | 'nobody'; trip_made: boolean; note: string | null };
export type CancelCase = {
    id: string;
    cancelled_by: 'driver' | 'customer';
    cancelled_at: string;
    reason: string;
    /** Hasta cuándo puede contestar las preguntas (null: ya no hace falta). */
    answer_until: string | null;
    status: 'following' | 'review' | 'decided';
    /** Si cuenta en su tasa (null: sin decidir). */
    counts: boolean | null;
    decision_note: string | null;
    claimable: boolean;
    claimed: boolean;
};
export type MyCancellations = { cancelaciones: CancelCase[]; stats: { caused: number; delivered: number; rate: number | null } };

/**
 * Las cuentas de un viaje que se le ofrece (`estimateTrip` del repo de Smayta):
 * `fare` (tarifa) menos `taxes` (impuestos) y `commission` es `net`, que es una
 * estimación: el importe definitivo es el de la liquidación.
 */
export type OfferEarnings = { currency_code: string; fare: number; taxes: number; price: number; commission_rate: number; commission: number; net: number };

export const smayta = {
    async login(email: string, password: string): Promise<void> {
        const { token } = await request<{ token: string }>('/auth/customer/emailpass', { method: 'POST', body: { email: email.trim(), password }, token: null });
        setSmaytaToken(token);
    },

    /** Botones de «Continuar con Google/Apple/Facebook» que tiene encendidos el servidor del país. */
    async socialProviders(): Promise<string[]> {
        const r = await request<{ proveedores?: string[] }>('/store/entrar-social/proveedores', { token: null });
        return Array.isArray(r?.proveedores) ? r.proveedores : [];
    },

    /** Cambia el código de la vuelta (con el verificador PKCE) por la sesión de la cuenta Smayta. */
    async socialExchange(codigo: string, verificador: string): Promise<void> {
        const { token } = await request<{ token: string }>('/store/entrar-social/canjear', { method: 'POST', body: { codigo, verificador }, token: null });
        if (!token) throw new SmaytaApiError(400, 'fallo');
        setSmaytaToken(token);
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
        const { token } = await request<{ token: string }>('/auth/customer/emailpass/register', { method: 'POST', body: { email, password: input.password }, token: null });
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

    /**
     * La oferta en exclusiva que espera su respuesta (reparto por puntos de
     * Smayta), con los segundos que le quedan según el servidor. null si no tiene
     * ninguna, si no ha entrado con su cuenta de Smayta o si el servidor aún no lo tiene.
     */
    async miOferta(): Promise<MyOffer | null> {
        if (!getSmaytaToken()) return null;
        try {
            const r = await request<{ oferta?: MyOffer | null }>('/store/transporte/transportista/oferta');
            return r?.oferta ?? null;
        } catch (error) {
            if (error instanceof SmaytaApiError && error.status === 404) return null;
            throw error;
        }
    },

    /** Rechaza la oferta en exclusiva: pasa enseguida al siguiente conductor (cuenta como no aceptada). */
    async rechazarOferta(id: string): Promise<void> {
        await request(`/store/transporte/transportista/oferta/${encodeURIComponent(id)}/rechazar`, { method: 'POST' });
    },

    /**
     * Lo que gana con un viaje y si se puede cancelar. null si no ha entrado con
     * su cuenta de Smayta, si el viaje no es suyo o si el servidor aún no lo tiene.
     */
    async miViaje(orderId: string): Promise<MyTrip | null> {
        if (!getSmaytaToken()) return null;
        try {
            const r = await request<{ viaje?: MyTrip | null }>(`/store/transporte/transportista/viajes/${encodeURIComponent(orderId)}`);
            return r?.viaje ?? null;
        } catch (error) {
            if (error instanceof SmaytaApiError && error.status === 404) return null;
            throw error;
        }
    },

    /** Cancela un viaje aceptado, con el motivo y sus últimas posiciones (docs/transporte.md, «Cancelar un viaje aceptado»). */
    async cancelarViaje(orderId: string, input: { reason: CancelReason; note: string | null; positions: TripPosition[] }): Promise<CancelCase> {
        const { cancelacion } = await request<{ cancelacion: CancelCase }>(`/store/transporte/transportista/viajes/${encodeURIComponent(orderId)}/cancelar`, { method: 'POST', body: input });
        return cancelacion;
    },

    /** Sus cancelaciones y su tasa. null si el servidor aún no lo tiene o no ha entrado con su cuenta. */
    async misCancelaciones(): Promise<MyCancellations | null> {
        if (!getSmaytaToken()) return null;
        try {
            return await request<MyCancellations>('/store/transporte/transportista/cancelaciones');
        } catch (error) {
            if (error instanceof SmaytaApiError && error.status === 404) return null;
            throw error;
        }
    },
    async contestarCancelacion(id: string, answers: CancelAnswers): Promise<CancelCase> {
        const { cancelacion } = await request<{ cancelacion: CancelCase }>(`/store/transporte/transportista/cancelaciones/${encodeURIComponent(id)}/respuestas`, {
            method: 'POST',
            body: answers,
        });
        return cancelacion;
    },
    async reclamarCancelacion(id: string, text: string): Promise<CancelCase> {
        const { cancelacion } = await request<{ cancelacion: CancelCase }>(`/store/transporte/transportista/cancelaciones/${encodeURIComponent(id)}/reclamar`, {
            method: 'POST',
            body: { text },
        });
        return cancelacion;
    },

    /** Tarifa, deducciones y ganancia estimada del viaje, o null si no se sabe (servidor antiguo, conductor de una empresa, sin cuenta de Smayta). */
    async gananciaOferta(orderId: string): Promise<OfferEarnings | null> {
        if (!getSmaytaToken()) return null;
        const { ganancia } = await request<{ ganancia: OfferEarnings | null }>(`/store/transporte/transportista/oferta/viaje/${encodeURIComponent(orderId)}/ganancia`);
        return ganancia ?? null;
    },

    /** La ruta en dos tramos con el tráfico. La calcula el servidor: la clave de Google de pago no va en la app. */
    async rutaOferta(orderId: string, position: { latitude: number; longitude: number } | null): Promise<OfferRoute | null> {
        if (!getSmaytaToken()) return null;
        const { ruta } = await request<{ ruta: OfferRoute | null }>(`/store/transporte/transportista/oferta/viaje/${encodeURIComponent(orderId)}/ruta`, {
            method: 'POST',
            body: position ?? {},
        });
        return ruta ?? null;
    },

    logout() {
        clearSmaytaToken();
    },

    async me(): Promise<{ id: string; email: string; first_name: string | null; last_name: string | null; phone: string | null }> {
        const { customer } = await request<{ customer: any }>('/store/customers/me?fields=id,email,first_name,last_name,phone');
        return customer;
    },

    async transportista(): Promise<MiTransportista | null> {
        const { transportista } = await request<{ transportista: MiTransportista | null }>('/store/transporte/transportista');
        return transportista;
    },

    async saveTransportista(input: TransportistaInput): Promise<MiTransportista> {
        const { transportista } = await request<{ transportista: MiTransportista }>('/store/transporte/transportista', { method: 'POST', body: input });
        return transportista;
    },

    async uploadDocument(kind: DocumentKind, file: PhotoFile, expiresAt: string | null): Promise<MiTransportista> {
        const form = new FormData();
        form.append('file', file as any);
        form.append('kind', kind);
        if (expiresAt) form.append('expires_at', expiresAt);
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

    async submitIdentity(input: { country: string; document_type: string; nin?: string | null; front: PhotoFile; back: PhotoFile | null; selfie: PhotoFile }): Promise<IdentityView> {
        const form = new FormData();
        form.append('country', input.country);
        form.append('document_type', input.document_type);
        form.append('consent', 'true');
        // Argelia: el NIN (18 cifras del anverso de la CNI), que no va en la MRZ.
        if (input.nin) form.append('nin', input.nin);
        form.append('front', input.front as any);
        if (input.back) form.append('back', input.back as any);
        form.append('selfie', input.selfie as any);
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

/** Página pública de la web de Smayta en el país de la app (no necesita la cuenta). */
export const smaytaWebPageUrl = (path: string) => `${smaytaWebUrl()}/${smaytaWebCountry()}${path}`;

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
        return smaytaWebPageUrl(fallbackPath);
    }
}
