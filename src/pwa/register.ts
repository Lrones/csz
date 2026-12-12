/**
 * Installed app (PWA) on the page side: registers the offline service worker, offers
 * "Install app" in the File menu where the browser allows it, tells the user when a new version
 * is ready, and opens files that the operating system hands to the installed app.
 * Nothing here sends data anywhere: the service worker only keeps the app's own files.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface LaunchParams {
  files: readonly FileSystemFileHandle[];
}

export interface PwaHooks {
  /** Shows a message in the status line. */
  status: (text: string) => void;
  /** Opens a file handed over by the operating system (installed app, "Open with CSZ"). */
  openFile: (file: File) => void;
}

/** True when the page runs as the installed app (own window). */
export function runsInstalled(): boolean {
  return window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function initPwa(hooks: PwaHooks, installButton: HTMLButtonElement | null): void {
  // Offline: everything but the online structure search keeps working.
  window.addEventListener('offline', () => hooks.status('Offline: CSZ keeps working; only the online structure search needs the internet.'));
  window.addEventListener('online', () => hooks.status('Back online.'));

  // Files opened with the installed app ("Open with" in the file manager): read locally.
  const lq = (window as { launchQueue?: { setConsumer: (f: (p: LaunchParams) => void) => void } }).launchQueue;
  lq?.setConsumer(async (params) => {
    for (const handle of params.files ?? []) hooks.openFile(await handle.getFile());
  });

  if (!__PWA__ || !('serviceWorker' in navigator) || !window.isSecureContext || location.protocol === 'file:') return;

  let deferred: InstallPromptEvent | null = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    if (installButton) installButton.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    if (installButton) installButton.hidden = true;
    hooks.status('CSZ is installed: start it like any other app, also without internet.');
  });
  installButton?.addEventListener('click', async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    installButton.hidden = true;
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        const offerUpdate = (w: ServiceWorker) => showUpdate(() => w.postMessage('skipWaiting'));
        if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          w?.addEventListener('statechange', () => {
            if (w.state !== 'installed') return;
            // First install: the app is now kept for offline use. Later: a new version waits.
            if (navigator.serviceWorker.controller) offerUpdate(w);
            else hooks.status('CSZ is now available offline on this device.');
          });
        });
      })
      .catch(() => {
        /* no offline copy; the app still works online */
      });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    });
  });
}

/** A small bar: a new version is ready; reloading uses it (the user saves first if needed). */
function showUpdate(apply: () => void): void {
  if (document.getElementById('update-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'update-bar';
  bar.className = 'update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>A new version of CSZ is ready. Save your drawing, then reload to use it.</span>';
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.textContent = 'Reload';
  reload.addEventListener('click', apply);
  const later = document.createElement('button');
  later.type = 'button';
  later.textContent = 'Later';
  later.addEventListener('click', () => bar.remove());
  bar.append(reload, later);
  document.body.append(bar);
}
