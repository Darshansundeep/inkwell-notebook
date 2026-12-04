// Hosted mode: when the app is served together with the Inkwell API (Vercel), learners sign in and
// all answers go through the API, which holds the model keys and the quotas. Served anywhere else
// (GitHub Pages, the DGX Spark), the app keeps working with models set up on the device.
const KEY = 'inkwell.session';

export const account = {
  hosted: false,
  signupOpen: false,
  session: null,

  async detect() {
    try {
      const r = await fetch('/api/auth?action=config', { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      this.hosted = !!j?.hosted;
      this.signupOpen = !!j?.signupOpen;
    } catch { this.hosted = false; }
    try { this.session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { this.session = null; }
    return this.hosted;
  },
  get signedIn() { return !!this.session?.access_token; },
  save(s) { this.session = s; localStorage.setItem(KEY, JSON.stringify(s)); },
  signOut() { this.session = null; localStorage.removeItem(KEY); },

  async call(action, body) {
    const r = await fetch(`/api/auth?action=${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || 'Something went wrong. Please try again.');
    return j;
  },
  async login(email, password) { this.save(await this.call('login', { email, password })); },
  async signup(email, password, code) { this.save(await this.call('signup', { email, password, code })); },

  // Returns a valid access token, refreshing it when it is about to expire.
  async token() {
    const s = this.session;
    if (!s) return '';
    if (s.expires_at && s.expires_at * 1000 - Date.now() < 90_000) {
      try { this.save({ ...s, ...(await this.call('refresh', { refresh_token: s.refresh_token })) }); }
      catch { this.signOut(); return ''; }
    }
    return this.session.access_token;
  },
  async me() {
    const r = await fetch('/api/auth?action=me', { headers: { authorization: `Bearer ${await this.token()}` }, cache: 'no-store' });
    if (r.status === 401) { this.signOut(); return null; }
    return r.ok ? r.json() : null;
  },
  // The one model a hosted learner uses: the Inkwell API itself.
  provider() {
    return { id: 'inkwell', name: 'Inkwell', type: 'openai', baseUrl: location.origin + '/api/v1', model: 'inkwell', apiKey: this.session?.access_token || '', vision: true };
  },
};
