// Minimal Supabase client over fetch (GoTrue auth + PostgREST). No npm dependencies.

export function supabaseConfigured(env = process.env) {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);
}

export function createSupabase({ url, anonKey, serviceKey = '', fetch = globalThis.fetch }) {
  const base = String(url).replace(/\/+$/, '');

  async function call(path, { method = 'GET', body, key = anonKey, token, headers = {} } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        apikey: key,
        authorization: `Bearer ${token || key}`,
        'content-type': 'application/json',
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    if (!res.ok) {
      const err = new Error((json && (json.msg || json.message || json.error_description || json.error)) || `HTTP ${res.status}`);
      err.status = res.status;
      err.body = json;
      throw err;
    }
    return json;
  }

  return {
    /** Sign in with email + password; returns the GoTrue session. */
    passwordGrant(email, password) {
      return call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    },
    /** The user behind an access token, or null if the token is invalid. */
    async getUser(accessToken) {
      try { return await call('/auth/v1/user', { token: accessToken }); } catch { return null; }
    },
    /** Create a confirmed auth user (service role). */
    adminCreateUser({ email, password, app_metadata }) {
      return call('/auth/v1/admin/users', {
        method: 'POST', key: serviceKey, token: serviceKey,
        body: { email, password, email_confirm: true, app_metadata },
      });
    },
    /** PostgREST call. Uses the service role unless a user token is given. */
    rest(path, { method = 'GET', body, token, prefer } = {}) {
      return call('/rest/v1/' + path.replace(/^\/+/, ''), {
        method, body, key: token ? anonKey : serviceKey, token: token || serviceKey,
        headers: prefer ? { prefer } : {},
      });
    },
  };
}
