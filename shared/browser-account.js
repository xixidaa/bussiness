// Only this session identifier is visible to JS. The credential lives in an HttpOnly cookie.
const key = 'receipt-web-account-v1';
function readId() {
  try { return localStorage.getItem(key); } catch { return null; }
}
let activeId = typeof window === 'undefined' ? null : readId();
export const browserSessionId = () => activeId;

export function rememberBrowserSession(id) {
  // A delayed failure/logout from a previous tab must not clear a newer session.
  if (!id && readId() !== activeId) return false;
  try {
    if (id) localStorage.setItem(key, id);
    else localStorage.removeItem(key);
    activeId = id || null;
    return true;
  } catch {
    return false;
  }
}

export function browserHeaders(id) {
  const headers = { 'X-Receipt-Web': '1' };
  if (id) headers['X-Receipt-Session'] = id;
  return headers;
}

export function monitorAccount() {
  try { sessionStorage.removeItem('merchant-receipt-session'); } catch { /* private browsing */ }
  const reload = () => {
    document.documentElement.style.visibility = 'hidden';
    window.location.reload();
  };
  window.addEventListener('storage', event => {
    if ((!event.key || event.key === key) && activeId !== readId()) reload();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted || activeId !== readId()) reload();
  });
}
