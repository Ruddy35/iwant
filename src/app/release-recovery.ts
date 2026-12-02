const recoveryKey = 'wishlist:chunk-reload';
const cooldownMs = 30_000;

export function installReleaseRecovery() {
  window.addEventListener('vite:preloadError', event => {
    if (document.querySelector('dialog[open], form#editor-form, .list-tools.is-on')) return;
    try {
      const now = Date.now();
      const last = Number(sessionStorage.getItem(recoveryKey));
      if (last > 0 && now - last < cooldownMs) return;
      sessionStorage.setItem(recoveryKey, String(now));
    } catch {
      // Without a persistent guard a failed asset could reload in a loop.
      return;
    }
    event.preventDefault();
    location.reload();
  });
}
