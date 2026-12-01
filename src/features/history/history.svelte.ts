import { api } from '../../platform/api.ts';
import type { ActivityActor, ActivityEvent, HistoryResponse } from '../../shared/types.ts';

export function createHistory() {
  const state = $state({
    events: [] as ActivityEvent[],
    actors: [] as ActivityActor[],
    actor: '',
    nextCursor: null as number | null,
    error: '',
    loading: false,
  });
  let listId: string | undefined;
  let request: AbortController | undefined;
  let retryCursor: number | null = null;

  async function load(cursor: number | null = null) {
    if (!listId) return;
    request?.abort();
    const { signal } = request = new AbortController();
    retryCursor = cursor;
    state.loading = true;
    state.error = '';
    const query = new URLSearchParams();
    if (cursor) query.set('before', String(cursor));
    if (state.actor) query.set('actor', state.actor);
    try {
      const result = await api<HistoryResponse>(`/lists/${listId}/history?${query}`, 'GET', undefined, signal);
      if (signal.aborted) return;
      state.events = cursor ? [...state.events, ...result.events] : result.events;
      state.actors = result.actors;
      state.nextCursor = result.nextBefore;
    } catch (error) {
      if (!signal.aborted) state.error = error instanceof Error ? error.message : 'Не удалось загрузить историю.';
    } finally {
      if (!signal.aborted) state.loading = false;
    }
  }

  function open(id: string) {
    if (listId !== id) state.actors = [];
    listId = id;
    filter('');
  }

  function filter(actor: string) {
    state.actor = actor;
    state.events = [];
    state.nextCursor = null;
    void load();
  }

  return {
    state,
    open,
    filter,
    more: () => load(state.nextCursor),
    retry: () => load(retryCursor),
    abort: () => request?.abort(),
  };
}
