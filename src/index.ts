/** The SFTP tab. CloudCLI imports this module and calls mount and unmount. */

import { createBrowser } from './ui/browser.js';
import type { Session } from './ui/browser.js';
import { closeDialogs } from './ui/dialog.js';
import { h } from './ui/dom.js';
import { createRpc } from './ui/host.js';
import type { HostApi } from './ui/host.js';
import { createServersView, signIn } from './ui/servers.js';
import { injectStyles } from './ui/styles.js';

/** This browser tab's session, so that a reload or a look at another tab picks it up again. */
const SESSION_KEY = 'sftp-session';
const NARROW_PX = 700;
/** Below this a pane has no room for dates. */
const TIGHT_PX = 1000;

function readSession(): Session | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return typeof stored?.connectionId === 'string' && typeof stored.path === 'string' ? stored : null;
  } catch {
    return null;
  }
}

function writeSession(session: Session | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* private mode */ }
}

const mounted = new WeakMap<HTMLElement, () => void>();

export function mount(container: HTMLElement, api: HostApi): void {
  injectStyles();
  const rpc = createRpc(api);
  const root = h('div', { class: 'sx-root' });
  container.replaceChildren(root);
  let destroyView = () => {};
  let isGone = false;
  let isConnecting = false;

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  const toast = (message: string) => {
    root.querySelector('.sx-toast')?.remove();
    clearTimeout(toastTimer);
    const element = h('div', { class: 'sx-toast', role: 'status' }, message);
    root.append(element);
    toastTimer = setTimeout(() => element.remove(), 6000);
  };

  const show = (element: HTMLElement, destroy = () => {}) => {
    destroyView();
    closeDialogs();
    destroyView = destroy;
    root.replaceChildren(element);
  };

  const connect = async (serverId: string, path?: string) => {
    if (isConnecting) return;
    isConnecting = true;
    toast('Connecting…');
    try {
      const step = await signIn(root, rpc, serverId, () => isGone);
      if (isGone) return;
      root.querySelector('.sx-toast')?.remove();
      if (step) showBrowser({ connectionId: step.connectionId, serverId, name: step.name, path: path ?? step.path });
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    } finally {
      isConnecting = false;
    }
  };

  const showServers = () => {
    writeSession(null);
    show(createServersView(root, rpc, (server) => void connect(server.id), () => void openHost()));
  };

  /** The machine CloudCLI runs on: where the tab starts. `path` keeps a folder across a restart of the plugin. */
  const openHost = async (path?: string) => {
    const project = api.context.project?.path ?? '';
    try {
      const { connectionId, name, home, path: start } = await rpc<{ connectionId: string; name: string; home: string; path: string }>('connect/host', { project });
      if (!isGone) showBrowser({ connectionId, serverId: '', name, path: path ?? start, host: { home, project } });
    } catch (error) {
      if (isGone) return;
      // The list has a way to try again.
      showServers();
      toast(error instanceof Error ? error.message : String(error));
    }
  };

  const showBrowser = (session: Session) => {
    let current = session;
    writeSession(session);
    const { element, destroy } = createBrowser({
      root, api, rpc, session, toast,
      remember: (changed) => {
        current = changed;
        writeSession(changed);
      },
      reconnect: () => void (session.host ? openHost(current.path) : connect(session.serverId, current.path)),
      leave: showServers,
    });
    show(element, destroy);
  };

  const measure = new ResizeObserver(([entry]) => {
    const { width } = entry.contentRect;
    root.classList.toggle('sx-narrow', width < NARROW_PX);
    root.classList.toggle('sx-tight', width < 480 || (width >= NARROW_PX && width < TIGHT_PX));
  });
  measure.observe(root);

  const session = readSession();
  const project = api.context.project?.path ?? '';
  if (session && (!session.host || !project || session.host.project === project)) showBrowser(session);
  else void openHost();

  mounted.set(container, () => {
    isGone = true;
    destroyView();
    closeDialogs();
    measure.disconnect();
    clearTimeout(toastTimer);
    root.remove();
  });
}

export function unmount(container: HTMLElement): void {
  mounted.get(container)?.();
  mounted.delete(container);
}
