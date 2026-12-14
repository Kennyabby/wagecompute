import { generateClientTxnId } from '../clientTxnId';
import { plainFailure } from './plainErrors';

// In-memory only (never localStorage), the real, authoritative session is the
// httpOnly `accessToken`/`refreshToken` cookie the server already sets on every
// login and refresh (server verifyToken falls back to the cookie when no
// Authorization header is present, and /token refresh reads the cookie only).
// This in-memory copy is just a same-tab convenience for the Authorization
// header; storing it in localStorage instead would let any injected script
// read and reuse it indefinitely (XSS), whereas an in-memory variable dies
// with the page/tab and is never written to disk.
let inMemoryAccessToken = null;
export const setInMemoryAccessToken = (token) => { inMemoryAccessToken = token || null; };
export const clearInMemoryAccessToken = () => { inMemoryAccessToken = null; };
// Read-only access for the rare call site that can't go through fetchServer
// itself (e.g. Epsilon's streaming fetch, which needs a raw Response to read
// its body incrementally rather than the JSON-only shape fetchServer returns)
// but still wants the same same-tab Authorization header everything else gets.
export const getInMemoryAccessToken = () => inMemoryAccessToken;

// One token refresh at a time, shared by every request that needs it. Each
// refresh replaces the refresh token, so when a page sent several requests
// that were all refused together (a user without access to part of a
// module), each one refreshing for itself presented the token the first had
// just replaced, was turned down, and signed the user out.
// Only 401 or 403 means the sign-in is over. A server that is restarting, has
// lost its database or cannot be reached is asked once more, and then the
// person stays signed in and the request fails on its own.
const askForToken = async (server, lastTry = false) => {
    let resp = null
    try { resp = await fetch(server + '/token', { method: 'POST', credentials: 'include' }) } catch (e) { /* not reached */ }
    if (resp?.ok) return resp
    if (resp && [401, 403].includes(resp.status)) throw new Error('Token refresh refused')
    if (lastTry) throw Object.assign(new Error('Token refresh could not be checked'), { stillSignedIn: true })
    await new Promise((resolve) => setTimeout(resolve, 1500))
    return askForToken(server, true)
}
let refreshInFlight = null;
export const refreshAccessToken = (server) => {
    if (!refreshInFlight) {
        refreshInFlight = (async () => {
            const resp = await askForToken(server);
            const tokenResponse = await resp.json();
            if (tokenResponse?.accessToken) setInMemoryAccessToken(tokenResponse.accessToken);
            return tokenResponse?.accessToken || null;
        })().finally(() => {
            // Kept briefly, so requests refused a moment after it finished
            // use this result instead of starting another refresh.
            setTimeout(() => { refreshInFlight = null; }, 2000);
        });
    }
    return refreshInFlight;
};

// Electron desktop build only, set once TenantSetup.js's workspace picker
// resolves a local tenant, read on every request afterward so
// wageserver/InitializingModule/InitializeApp.js's tenant-resolution
// middleware can bind this request to it (there's no subdomain to resolve
// from when loaded at 127.0.0.1). window.electronAPI only exists when
// electron/preload.js actually ran (i.e. only inside the desktop shell), so
// a normal web page never has anything to read here and never sends this
// header, the whole mechanism is a no-op for the web build.
const DESKTOP_TENANT_STORAGE_KEY = 'desktop-selected-tenant';
export const setDesktopTenant = (tenantDb) => {
    try {
        if (tenantDb) window.localStorage.setItem(DESKTOP_TENANT_STORAGE_KEY, tenantDb);
        else window.localStorage.removeItem(DESKTOP_TENANT_STORAGE_KEY);
    } catch (e) { /* ignore */ }
};
export const getDesktopTenantHeader = () => {
    if (!window.electronAPI?.isElectron) return {};
    try {
        const tenantDb = window.localStorage.getItem(DESKTOP_TENANT_STORAGE_KEY);
        return tenantDb ? { 'x-desktop-tenant': tenantDb } : {};
    } catch (e) {
        return {};
    }
};

// Shared by every pre-login/public page that shows the tenant's own logo
// before any session exists (Login, Signup, Forgot Password, Tenant
// Renewal, License Expired, Payment Confirmation, ...), one fetch used
// everywhere instead of each page re-implementing it slightly differently,
// so a fix here (like adding the desktop tenant header) never has to be
// re-applied file by file again. Resolves the tenant the same way
// wageserver/UserModule/Users/userLogin.js's /public/company-profile route
// does: the x-desktop-tenant header first (Electron desktop, where the
// window's own hostname is always 127.0.0.1 and carries no real tenant),
// falling back to the page's real hostname (web, subdomain-based).
//
// Returns the tenant's logoUrl, or null when there is none (unrecognized
// host, or a real tenant that simply never uploaded one), callers show
// the platform's own default logo in either null case; only a genuinely
// uploaded logo ever overrides it.
//
// `server` (the same origin every other fetchServer call already targets)
// is required, not optional, a bare relative fetch here would resolve
// against whatever origin the PAGE ITSELF loaded from. That's harmless in
// production (wageserver serves both the API and the built SPA from one
// origin), but in local dev the frontend (CRA's own dev server) and the
// backend are different origins entirely, so a relative fetch silently hit
// CRA's own dev server instead, which has no idea what this path is and
// just serves back its own index.html, making the logo look like it's
// always missing even when the real data and the real API are both fine.
// Confirmed exactly this way against a real dev environment.
export const fetchPublicCompanyLogo = async (server) => {
    try {
        const host = window.location.hostname;
        const resp = await fetch(`${server}/public/company-profile?host=${encodeURIComponent(host)}`, {
            headers: getDesktopTenantHeader(),
        });
        if (!resp.ok) return null;
        const body = await resp.json();
        return body?.record?.logoUrl || null;
    } catch (e) {
        return null;
    }
};

// Electron desktop build only. These /desktop/* routes run before any
// tenant/session exists (setup, license, master password, the workspace
// picker, and resuming a different local database's session), so they're
// called directly with fetch rather than the main fetchServer function below
// (that one assumes an already-known tenant/session). Same server origin
// either way, `server` here already resolves to window.location.origin for
// the desktop build (App.js's SERVER constant), i.e. wherever
// electron/main.js's spawned wageserver actually ends up listening.
export const callDesktop = async (server, path, body, setupToken) => {
    try {
        const resp = await fetch(`${server}/${path}`, {
            method: body === undefined ? 'GET' : 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(setupToken ? { 'x-desktop-setup-token': setupToken } : {}),
            },
            credentials: 'include',
            ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        })
        const data = await resp.json().catch(() => ({}))
        return { ...data, ok: resp.ok && data.ok !== false }
    } catch (e) {
        return { ok: false, mess: 'Could not connect to the local server. Please try again.' }
    }
}

// Every document create call gets a stable idempotency key generated exactly
// once here (rather than requiring every calling component to remember to add
// one), a retried request (network timeout, offline-queue replay) carries the
// same clientTxnId, so the server recognizes it as the same record instead of
// creating a duplicate. Injected centrally so no create call site is missed.
// Dedicated atomic posting routes (Accommodations/Rentals/Sales, bypass the
// generic createDoc gateway so their booking + GL posting can happen in one
// server-side request) each read their own numbered document's idempotency
// key from a top-level `clientTxnId`, not `body.update.clientTxnId`, they
// don't match either branch above, so every request from them arrived with
// no clientTxnId at all, and the *second* one ever posted at each endpoint
// collided with the first's `null` entry on the collection's unique index
// (E11000 duplicate key error, document never created). Add any future
// dedicated posting route's endpoint name here too.
const TOP_LEVEL_CLIENT_TXN_ID_ENDPOINTS = [
    'accommodations/postAccommodationCharge',
    'rentals/postRental',
    'sales/postSalesSession',
];

const ensureClientTxnId = (endpoint, body) => {
    if (!body || typeof body !== 'object') return body;
    if (endpoint === 'createDoc' && body.update && typeof body.update === 'object' && !Array.isArray(body.update)) {
        if (!body.update.clientTxnId) {
            return { ...body, update: { ...body.update, clientTxnId: generateClientTxnId() } };
        }
    }
    if (endpoint === 'createManyDocs' && Array.isArray(body.update)) {
        return {
            ...body,
            update: body.update.map((doc) => (doc && !doc.clientTxnId ? { ...doc, clientTxnId: generateClientTxnId() } : doc)),
        };
    }
    if (TOP_LEVEL_CLIENT_TXN_ID_ENDPOINTS.includes(endpoint) && !body.clientTxnId) {
        return { ...body, clientTxnId: generateClientTxnId() };
    }
    return body;
};

// Posting Tiering Model: Tier A (POS sale, Delivery order, session/table state,
// InventoryTransactions) is already handled by the offline queue
// (offlineDb.js/offlineSync.js) and must keep working instantly offline, it
// is never gated here. Tier B, actions that need live backend state to be
// correct (manual journal entries, period closing, chart-of-accounts edits,
// business-partner invoices/bills/payments, subscription/billing actions) has
// no offline queue and shouldn't get one; these are blocked with a clear
// message instead of attempting a write that would fail ambiguously or worse,
// silently succeed against stale local assumptions.
let currentIsFullyConnected = true;
export const setConnectivityStatus = (isConnected) => { currentIsFullyConnected = isConnected !== false; };

const TIER_B_ENDPOINT_PREFIXES = ['business-partners/', 'billing/', 'accounting/', 'bc/', 'employees/', 'departments/', 'positions/'];
const TIER_B_EXACT_ENDPOINTS = ['createGeneralLedgerEntry', 'initializeChartOfAccounts'];

const isTierBRequest = (endpoint, body) => {
    if (TIER_B_EXACT_ENDPOINTS.includes(endpoint)) return true;
    if (TIER_B_ENDPOINT_PREFIXES.some((prefix) => endpoint.startsWith(prefix))) return true;
    // Chart-of-accounts edits go through the same generic create/update
    // endpoints Tier A collections use, so this checks the target collection
    // specifically rather than gating the whole endpoint.
    if (['createDoc', 'updateOneDoc', 'createManyDocs', 'updateManyDocs', 'removeDoc'].includes(endpoint)) {
        if (body?.collection === 'ChartOfAccounts') return true;
    }
    return false;
};

const fetchServer = async (method, rawBody, endpoint, server, signal) => {
    const body = ensureClientTxnId(endpoint, rawBody);
    if (!currentIsFullyConnected && isTierBRequest(endpoint, body)) {
        return {
            err: true,
            offline: true,
            mess: 'No connection to server. This action requires a live connection and cannot be completed offline.',
        };
    }
    // Skip auth checks for login and token endpoints
    const isAuthEndpoint = [
        'login',
        'token',
        'authenticateUser',
        'authenticateTenantAdmin',
        'authenticateUserTwoStep',
        'authenticateTenantAdminTwoStep',
        'redeemTenantAdminHandoff',
        'admin/auth/login'
    ].includes(endpoint);
    const normalizedMethod = String(method || 'GET').toUpperCase();
    const supportsRequestBody = !['GET', 'HEAD'].includes(normalizedMethod);
    const requestUrl = server
        ? new URL(`${server}/${endpoint}`)
        : new URL(`/${endpoint}`, window.location.origin);

    if (!supportsRequestBody && body && typeof body === 'object') {
        Object.entries(body).forEach(([key, value]) => {
            if (value === undefined || value === null || value === '') return;
            requestUrl.searchParams.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
        });
    }

    // Attach in-memory access token (if any) to Authorization header for cross-origin requests
    const storedToken = inMemoryAccessToken;
    const desktopTenantHeader = getDesktopTenantHeader();

    const data = {
        method: normalizedMethod,
        credentials: 'include',
        headers: supportsRequestBody ? {
            'Content-Type': 'application/json',
            ...(storedToken ? { 'Authorization': `Bearer ${storedToken}` } : {}),
            ...desktopTenantHeader,
        } : { ...(storedToken ? { 'Authorization': `Bearer ${storedToken}` } : {}), ...desktopTenantHeader },
    };

    if (supportsRequestBody) {
        data.body = JSON.stringify({
            ...(body || {})
        });
    }
    
    if (signal) {
        data.signal = signal;
    } else {
        delete data.signal;
    }
    try {
        let resp = await fetch(requestUrl.toString(), data);
        
        // Skip token refresh for auth-related endpoints
        if ((resp.status === 403 || resp.status === 401) && !isAuthEndpoint) {
            // Token expired, try refreshing
            try {
                const accessToken = await refreshAccessToken(server);
                if (accessToken) {
                    data.headers = {
                        ...(data.headers || {}),
                        'Authorization': `Bearer ${accessToken}`
                    };
                }

                // Retry the original request with new token
                try { resp = await fetch(requestUrl.toString(), data); } catch (e) { throw Object.assign(e, { stillSignedIn: true }) }
                
                // If we get another 401 after refresh, session is truly expired
                if (resp.status === 401) {
                    throw new Error('Session expired after token refresh');
                }

                const responseData = await resp.json().catch(() => ({ mess: `Server returned an unreadable response (${resp.status}). Please retry.` }));
                // A non-401 error here (e.g. 403 "Workspace Suspended" from a
                // route that's genuinely off-limits, not an auth failure) is
                // NOT a session problem, but it's still an error, and must be
                // reported as one rather than silently returned as a success.
                if (!resp.ok) {
                    return { err: true, status: resp.status, ...plainFailure(responseData) };
                }
                return { err: false, ...responseData };

            } catch (error) {
                if (error.name === 'AbortError') return { err: true, mess: 'Request aborted' };
                if (error.stillSignedIn) return { err: true, status: 503, mess: 'Could not reach the server. You are still signed in. Try again in a moment.' };
                console.error('Session expired or refresh failed:', error);
                // Clear any sensitive data
                window.localStorage.removeItem('sessn-cmp');
                window.localStorage.removeItem('sess-recg-id');
                window.localStorage.removeItem('idt-curr-usr');
                window.localStorage.removeItem('sessn-id');
                clearInMemoryAccessToken();
                
                // Only redirect if not already on login page to prevent loops
                if (!window.location.pathname.includes('/login')) {
                    const redirectUrl = window.location.pathname + window.location.search;
                    window.localStorage.setItem('lgt-mess', 'Your session has expired. Please log in again.');
                    window.localStorage.setItem('redirectAfterLogin', redirectUrl);
                    
                    // Use replaceState to prevent adding to browser history
                    window.history.replaceState(null, null, '/login');
                    window.dispatchEvent(new Event('popstate'));
                }
                
                return { err: true, message: 'Session expired. Please log in again.' };
            }
        }

        let response = {};
        try {
            response = await resp.json()
        } catch (parseError) {
            response = {
                err: true,
                mess: resp.status === 413
                    ? 'The request is too large for the server to accept. Please use a smaller image or reduce camera resolution before uploading.'
                    : `Server returned an unreadable response (${resp.status}). Please retry.`,
            }
        }
        // On login (authenticateUser) keep the returned accessToken in memory only,
        // for this tab's Authorization header use, the httpOnly cookie the server
        // already set is the real, persistent session.
        if (!response.err && response.accessToken) {
            setInMemoryAccessToken(response.accessToken);
        }
        if (!resp.ok) {
            return { err: true, status: resp.status, ...plainFailure(response) }
        }

        return { ok: true, err: false, status: resp.status, ...(response.ok === false || response.err === true ? plainFailure(response) : response) }

    } catch (error) {
        // Handle different types of errors
        console.log('Error Details:',error)
        if (error.name === 'AbortError') {
            return {err: true, mess: "Request aborted"}
        }else if (error.name === 'Forbidden'){
            return {err: true, mess: "Forbidden, No Token Found"}
        }else if (error.name === 'Unauthorized'){
            return {err: true, mess: ""}   
        }
        return {err: true, mess: "Could not connect to server. Please check your internet connection"}
    }
}

export default fetchServer
