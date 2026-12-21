// A first install also claims the page. Only an actual replacement of
// the controlling worker means a new shell is ready for an open game.
let ready = false;
const listeners = new Set<() => void>();

export function updateReady() { return ready; }
// The title, map and shift mount separate notices. Defer this worker across
// those screens until the next launch or a newer worker takes control.
export function deferUpdate() {
  ready = false;
  for (const notify of listeners) notify();
}
export function subscribeUpdates(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function watchForUpdates(container: ServiceWorkerContainer) {
  let previous = container.controller;
  container.addEventListener('controllerchange', () => {
    const current = container.controller;
    if (current && previous && current !== previous) {
      ready = true;
      for (const notify of listeners) notify();
    }
    previous = current;
  });
}

export function checkForUpdates(registration: ServiceWorkerRegistration) {
  let lastCheck = Date.now();
  const check = () => {
    if (ready || document.hidden || !navigator.onLine || registration.installing) return;
    if (Date.now() - lastCheck < 15000) return;
    lastCheck = Date.now();
    void registration.update().catch(() => { /* Retry after reconnecting. */ });
  };
  window.setInterval(check, 90000);
  window.addEventListener('online', check);
  document.addEventListener('visibilitychange', check);
}
