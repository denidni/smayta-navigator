/** Protocolo móvil; el adaptador debe usar almacenamiento seguro y propagar sus errores. */
export type SessionRealm = { country: 'es' | 'dz'; environment: 'pruebas' | 'produccion'; api_origin: string; app_kind: 'compras' | 'vendedores' | 'smaytago' };
export type RememberedAccess = SessionRealm & { session_id: string; actor_type: 'customer' | 'member'; actor_id: string; token: string; refresh_token: string; expires_in: number; refresh_expires_at: string };
type Saved = { version: 1; realm: SessionRealm; session: RememberedAccess; expires_at: number; pending: { nonce: string; started_at: number } | null; closing: boolean };
type Dependencies = {
  realm: SessionRealm;
  read: () => Promise<string | null>;
  write: (value: string | null) => Promise<void>;
  nonce: () => string;
  refresh: (body: { refresh_token: string; app_kind: SessionRealm['app_kind']; nonce: string }) => Promise<RememberedAccess>;
  revoke: (body: { refresh_token: string; app_kind: SessionRealm['app_kind'] }) => Promise<void>;
  now?: () => number;
  unauthorized: (error: unknown) => boolean;
};
const sameRealm = (a: SessionRealm, b: SessionRealm) => ['country', 'environment', 'api_origin', 'app_kind'].every(key => a[key as keyof SessionRealm] === b[key as keyof SessionRealm]);

/** Una instancia por país/app. Nunca reintenta automáticamente una compra o una mutación. */
export function createSessionRenewal(d: Dependencies) {
  const now = d.now ?? Date.now;
  let serial: Promise<unknown> = Promise.resolve();
  let epoch = 0;
  let locallyClosed = false;
  function run<T>(task: () => Promise<T>): Promise<T> {
    const result = serial.then(task, task);
    serial = result.then(() => undefined, () => undefined);
    return result;
  }
  function validSession(s: RememberedAccess): boolean {
    return !!s && sameRealm(s,d.realm) && /^appses_[a-f0-9]{64}$/.test(s.session_id) &&
      s.actor_type === (d.realm.app_kind === 'vendedores' ? 'member' : 'customer') && typeof s.actor_id === 'string' && !!s.actor_id &&
      typeof s.token === 'string' && s.token.length > 20 && typeof s.refresh_token === 'string' && s.refresh_token.startsWith('smayta_rt_') &&
      Number.isInteger(s.expires_in) && s.expires_in > 0 && s.expires_in <= 900 && Number.isFinite(Date.parse(s.refresh_expires_at));
  }
  async function load(): Promise<Saved | null> {
    const raw = await d.read();
    if (!raw) return null;
    let s: Saved;
    try { s = JSON.parse(raw); } catch { throw new Error('APP_SESSION_STORAGE_INVALID'); }
    if (!s || s.version !== 1 || !s.realm || !sameRealm(s.realm,d.realm) || !validSession(s.session) || !Number.isFinite(s.expires_at) || typeof s.closing !== 'boolean' ||
      (s.pending !== null && (!s.pending || !/^[a-f0-9]{64}$/.test(s.pending.nonce) || !Number.isFinite(s.pending.started_at)))) throw new Error('APP_SESSION_STORAGE_INVALID');
    return s;
  }
  const save = (s: Saved | null) => d.write(s ? JSON.stringify(s) : null);
  async function revokeSaved(s: Saved): Promise<void> {
    await d.revoke({refresh_token:s.session.refresh_token,app_kind:d.realm.app_kind});
    await save(null);
  }
  /** Solo vuelve al origen fijo que emitió la respuesta; nunca cruza país o entorno. */
  async function discard(session: RememberedAccess): Promise<void> {
    if (!session || !sameRealm(session,d.realm) || typeof session.refresh_token !== 'string' || !session.refresh_token.startsWith('smayta_rt_') || session.refresh_token.length > 12000) return;
    try { await d.revoke({refresh_token:session.refresh_token,app_kind:d.realm.app_kind}); } catch { /* Mejor esfuerzo: conserva el error de persistencia o de cierre original. */ }
  }
  return {
    discard,
    /** Solo después de que el servidor haya comprobado la autenticación primaria. */
    install(session: RememberedAccess): Promise<void> {
      if (!validSession(session)) return discard(session).then(() => { throw new Error('APP_SESSION_RESPONSE_INVALID'); });
      const current = ++epoch;
      return run(async () => {
        let previous: Saved | null = null;
        try {
          if (current !== epoch) throw new Error('APP_SESSION_CHANGED');
          try { previous = await load(); } catch(error) {
            if (!(error instanceof Error) || error.message !== 'APP_SESSION_STORAGE_INVALID') throw error;
          }
          if (current !== epoch) throw new Error('APP_SESSION_CHANGED');
          await save({version:1,realm:{...d.realm},session,expires_at:now()+session.expires_in*1000,pending:null,closing:false});
          if (current !== epoch) throw new Error('APP_SESSION_CHANGED');
          locallyClosed = false;
        } catch(error) {
          if (!previous || previous.session.session_id !== session.session_id || current !== epoch) await discard(session);
          throw error;
        }
        if (previous && previous.session.session_id !== session.session_id) await discard(previous.session);
      });
    },
    access(expectedSessionId?: string): Promise<string | null> {
      const current = epoch;
      return run(async () => {
        if (locallyClosed) return null;
        const s = await load();
        if (current !== epoch) throw new Error('APP_SESSION_CHANGED');
        if (s && expectedSessionId && s.session.session_id !== expectedSessionId) throw new Error('APP_SESSION_CHANGED');
        if (!s) return null;
        if (s.closing) { try { await revokeSaved(s); } catch { /* Seguir cerrado, con el intento guardado. */ } return null; }
        if (Date.parse(s.session.refresh_expires_at) <= now()) { await save(null); return null; }
        if (!s.pending && s.expires_at > now()+30000) return s.session.token;
        if (s.pending && (now()-s.pending.started_at >= 60000 || s.pending.started_at > now()+1000)) {
          // La respuesta perdida ya no puede recuperarse con seguridad: exige autenticación normal.
          s.closing=true; await save(s); return null;
        }
        if (!s.pending) {
          const nonce=d.nonce();
          if (!/^[a-f0-9]{64}$/.test(nonce)) throw new Error('APP_SESSION_NONCE_INVALID');
          s.pending={nonce,started_at:now()};
          await save(s); // Debe finalizar ANTES del POST; un fallo no se traga.
        }
        let response: RememberedAccess;
        try { response=await d.refresh({refresh_token:s.session.refresh_token,app_kind:d.realm.app_kind,nonce:s.pending.nonce}); }
        catch(error) {
          if (current !== epoch) throw new Error('APP_SESSION_CHANGED');
          if (d.unauthorized(error)) { await save(null); return null; }
          throw error; // Mantiene la misma credencial y nonce para el reintento tras reinicio.
        }
        if (current !== epoch) throw new Error('APP_SESSION_CHANGED');
        if (!validSession(response) || response.session_id !== s.session.session_id || response.actor_id !== s.session.actor_id || response.actor_type !== s.session.actor_type) throw new Error('APP_SESSION_RESPONSE_INVALID');
        await save({...s,session:response,expires_at:now()+response.expires_in*1000,pending:null});
        return response.token;
      });
    },
    /** Invalida primero la respuesta que esté en vuelo; una salida sin red queda pendiente de revocar. */
    logout(): Promise<void> {
      ++epoch;
      locallyClosed = true;
      return run(async () => {
        const s=await load(); if (!s) return;
        s.closing=true; await save(s);
        try { await revokeSaved(s); } catch { /* Nunca vuelve a considerarse una sesión conectada. */ }
      });
    },
    flushRevocation(): Promise<void> {
      return run(async () => { const s=await load(); if(s?.closing) await revokeSaved(s); });
    }
  };
}
