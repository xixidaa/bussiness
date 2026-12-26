const KEY = 'receipt-preferred-view';

export function mobileHome({ pathname, search, hash }, userAgent, preference, auto = true) {
  // A specific route (including a legacy bookmark) always wins over device detection.
  if (pathname !== '/' || search || hash) return false;
  if (preference === 'desktop') return false;
  return preference === 'mobile' || (auto && /iPhone|iPod|Android.+Mobile|Windows Phone|Mobile.+MicroMessenger/i.test(userAgent));
}

export function preferredView() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function switchViewMode(mode) {
  try {
    if (mode === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch { /* The explicit links work even when the preference cannot be saved. */ }
  window.location.assign(mode === 'mobile' ? '/m/' : mode === 'desktop' ? '/#dashboard' : '/');
}
