import { telegramStartParam } from '../platform/telegram.ts';

export type Screen = 'lists' | 'list' | 'history' | 'detail';
export interface Route {
  view: Screen;
  id?: string;
  wishId?: string;
}

interface Entry {
  rootId: string | null;
  layer: boolean;
}

const lists: Route = { view: 'lists' };
let pending: { target: Route; rootId: string | null } | undefined;
let traversing = false;
let layerOpen = false;
let layerUrl: string | undefined;

function entry(): Entry | undefined {
  return history.state?.iwantNavigation;
}

function routeFor(id: string | undefined, view: Screen, wishId?: string): Route {
  if (view === 'lists' || !id) return lists;
  if (view === 'detail' && wishId) return { view, id, wishId };
  return { view: view === 'history' ? 'history' : 'list', id };
}

function locationRoute(): Route {
  const params = new URLSearchParams(location.search);
  const start = telegramStartParam || params.get('tgWebAppStartParam') || '';
  const id = params.has('list') ? params.get('list') || undefined
    : start.match(/^list_(demo|example|[a-f\d-]{36})$/)?.[1];
  const view = params.get('view');
  const wish = params.get('wish') || undefined;
  return routeFor(id, view === 'lists' || view === 'history' ? view : wish ? 'detail' : 'list', wish);
}

export function readRoute(): Route {
  return pending?.target ?? locationRoute();
}

export function parentRoute(route: Route, rootId = pending ? pending.rootId : entry()?.rootId ?? null): Route | undefined {
  if (route.view === 'history' || route.view === 'detail') return { view: 'list', id: route.id };
  if (route.view === 'list' && route.id !== rootId) return lists;
}

export function backAction(route: Route, layers: { overlay?: boolean; ordering?: boolean } = {}) {
  if (layers.overlay) return 'overlay';
  if (layers.ordering) return 'ordering';
  return parentRoute(route) ? 'parent' : 'close';
}

function routePath(route: Route, rootId: string | null): Route[] {
  const parent = parentRoute(route, rootId);
  return parent ? [...routePath(parent, rootId), route] : [route];
}

function sameRoute(a: Route, b: Route) {
  return a.view === b.view && a.id === b.id && a.wishId === b.wishId;
}

function write(route: Route, rootId: string | null, replace: boolean) {
  const url = new URL(location.href);
  for (const key of ['view', 'wish', 'list']) url.searchParams.delete(key);
  if (route.id) url.searchParams.set('list', route.id);
  if (route.wishId) url.searchParams.set('wish', route.wishId);
  if (route.view === 'history' || route.view === 'lists') url.searchParams.set('view', route.view);
  history[replace ? 'replaceState' : 'pushState']({
    ...history.state, iwantNavigation: { rootId, layer: false },
  }, '', url);
}

export function initNavigation() {
  pending = undefined;
  traversing = false;
  layerOpen = false;
  layerUrl = undefined;
  if (entry()) {
    // Reload keeps the route, while dialogs and their unsaved contents are transient.
    if (entry()?.layer) syncBackLayer(false);
    return;
  }
  const target = locationRoute();
  const rootId = target.id ?? null;
  history.replaceState({ ...history.state, iwantNavigation: { rootId, layer: false } }, '');
  const parent = parentRoute(target, rootId);
  if (parent) {
    write(parent, rootId, true);
    write(target, rootId, false);
  }
}

// Keep the browser stack in the same order as Telegram's parent routes. A sheet's
// temporary entry can become its destination, e.g. creating a list from My Lists.
function navigateTo(target: Route, rootId: string | null) {
  if (traversing) {
    pending = { target, rootId };
    return;
  }
  const current = locationRoute();
  const currentPath = routePath(current, entry()?.rootId ?? null);
  const targetPath = routePath(target, rootId);
  let shared = 0;
  while (shared < currentPath.length && shared < targetPath.length
    && sameRoute(currentPath[shared], targetPath[shared])) shared++;
  const depth = currentPath.length - 1 + Number(Boolean(entry()?.layer));
  const keep = Math.min(depth, shared, targetPath.length - 1);
  if (depth > keep) {
    pending = { target, rootId };
    traversing = true;
    history.go(keep - depth);
    return;
  }
  for (let i = shared; i < targetPath.length; i++) write(targetPath[i], rootId, i === depth);
}

export function pushRoute(id: string | undefined, screen: Screen, wishId?: string) {
  const target = routeFor(id, screen, wishId);
  if (sameRoute(readRoute(), target)) return;
  layerUrl = undefined;
  layerOpen = false;
  const rootId = id && id === entry()?.rootId ? id : null;
  navigateTo(target, rootId);
}

export function replaceRoute(id: string | undefined, screen: Screen, wishId?: string) {
  const target = routeFor(id, screen, wishId);
  if (sameRoute(readRoute(), target) && !entry()?.layer) write(target, entry()?.rootId ?? null, true);
  else pushRoute(id, screen, wishId);
}

export function backRoute() {
  if (traversing || !parentRoute(readRoute())) return;
  traversing = true;
  history.back();
}

export function syncBackLayer(active: boolean) {
  layerOpen = active;
  if (traversing || !entry()) return;
  if (active && !entry()?.layer) {
    layerUrl = location.href;
    history.pushState({ ...history.state, iwantNavigation: { ...entry(), layer: true } }, '');
  } else if (!active && entry()?.layer) {
    traversing = true;
    layerUrl = location.href;
    history.back();
  }
}

// Call first on popstate. Only an actual page change needs a new data load.
export function handleLayerPop(dismiss: () => void): boolean {
  traversing = false;
  if (pending) {
    const { target, rootId } = pending;
    pending = undefined;
    navigateTo(target, rootId);
    return true;
  }
  if (entry()?.layer) {
    // Forward/reload cannot restore a discarded editor or confirmation sheet.
    syncBackLayer(layerOpen);
    return true;
  }
  if (layerUrl === location.href) {
    layerUrl = undefined;
    if (layerOpen) {
      dismiss();
      // The editor may retain a form below the sheet or defer dismissal during a save.
      setTimeout(() => { if (layerOpen) syncBackLayer(true); }, 0);
    }
    return true;
  }
  layerUrl = undefined;
  return false;
}
