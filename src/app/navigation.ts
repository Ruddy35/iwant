import { telegramStartParam } from '../platform/telegram.ts';

export type Screen = 'list' | 'lists' | 'history';

export function readRoute(): { id: string | undefined; view: Screen } {
  const params = new URLSearchParams(location.search);
  const startParam = telegramStartParam || params.get('tgWebAppStartParam') || '';
  const id = params.has('list') ? params.get('list') || undefined : startParam.match(/^list_(demo|example|[a-f\d-]{36})$/)?.[1];
  const screen = params.get('view');
  return { id, view: screen === 'lists' || screen === 'history' ? screen : 'list' };
}

export function pushRoute(id: string | undefined, screen: Screen) {
  const url = new URL(location.href);
  url.searchParams.set('list', id || '');
  if (screen !== 'list') url.searchParams.set('view', screen);
  else url.searchParams.delete('view');
  if (url.href !== location.href) history.pushState({}, '', url);
}
