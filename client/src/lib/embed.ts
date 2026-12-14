/**
 * Auth for Nuage Call pages rendered inside HubSpot (calling widget, CRM card modals).
 *
 * Third-party iframes can't rely on our session cookie, so these pages keep a
 * short-lived bearer token (see server/embed-auth.ts) in sessionStorage and
 * attach it to every same-origin /api request.
 */

const TOKEN_KEY = 'nuage.embedToken';

export const isEmbeddedRoute = () => window.location.pathname.startsWith('/hubspot/');

function readToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return memoryToken;
  }
}

let memoryToken: string | null = null;

function writeToken(token: string | null) {
  memoryToken = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage blocked: keep it in memory for this page load
  }
}

export function hasEmbedToken() {
  return !!(readToken() || memoryToken);
}

export function clearEmbedToken() {
  writeToken(null);
}

/**
 * Patch window.fetch so existing hooks/providers (which call fetch('/api/...')
 * directly) carry the bearer token without being rewritten.
 */
export function installEmbedFetch() {
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const token = readToken() || memoryToken;
    if (!token) return originalFetch(input, init);

    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const resolved = new URL(url, window.location.origin);
    if (resolved.origin !== window.location.origin || !resolved.pathname.startsWith('/api/')) {
      return originalFetch(input, init);
    }

    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
    return originalFetch(input, { ...init, headers });
  };
}

export type EmbedLoginResult = { ok: true; pendingApproval: boolean } | { ok: false; error: string };

/**
 * Open "Sign in with HubSpot" in a top-level popup (first-party context, so
 * HubSpot's own login cookies work) and wait for the token.
 *
 * HubSpot's login pages set Cross-Origin-Opener-Policy, which cuts the
 * popup's link to us: postMessage never arrives and popup.closed reads true
 * while the user is still signing in. So we also hand the server a one-time
 * secret and poll it for the result; the postMessage path stays as a fast path.
 * Must be called from a click handler or the popup will be blocked.
 */
export function signInWithHubSpotPopup(): Promise<EmbedLoginResult> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const handoff = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

  return new Promise((resolve) => {
    const popup = window.open(
      `/api/auth/hubspot?embed=1&handoff=${handoff}`,
      'nuage-hubspot-login',
      'width=520,height=720,menubar=no,toolbar=no',
    );
    if (!popup) {
      resolve({ ok: false, error: 'Your browser blocked the sign-in window. Allow pop-ups and try again.' });
      return;
    }

    let finished = false;
    const startedAt = Date.now();
    const TIMEOUT_MS = 10 * 60 * 1000;

    function settle(data: any) {
      if (finished) return;
      finished = true;
      cleanup();
      if (data?.ok && typeof data.token === 'string') {
        writeToken(data.token);
        resolve({ ok: true, pendingApproval: !!data.pendingApproval });
      } else {
        resolve({ ok: false, error: data?.error || 'Sign-in failed' });
      }
    }

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== 'nuage:hubspot-auth') return;
      settle(event.data);
    };

    const poll = window.setInterval(async () => {
      if (finished) return;
      if (Date.now() - startedAt > TIMEOUT_MS) {
        finished = true;
        cleanup();
        resolve({ ok: false, error: 'Sign-in timed out. Please try again.' });
        return;
      }
      try {
        const res = await fetch(`/api/auth/hubspot/embed-result?handoff=${handoff}`, { cache: 'no-store' });
        if (!res.ok) return;
        const body = await res.json();
        if (body?.status === 'done') settle(body.result);
      } catch {
        // network blip: try again next tick
      }
    }, 1500);

    function cleanup() {
      window.removeEventListener('message', onMessage);
      window.clearInterval(poll);
    }

    window.addEventListener('message', onMessage);
  });
}
