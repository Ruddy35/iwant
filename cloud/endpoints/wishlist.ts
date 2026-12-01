import type { HomeResponse } from '../../src/shared/types.ts';
import { getList, history, reserve, visit } from '../lib/activity.ts';
import { example } from '../lib/demo.ts';
import { changeWish, createList, deleteList, editList, homeLists, reorderWishes } from '../lib/store.ts';
import { fail, fields, verifiedActor } from '../lib/validation.ts';
import type { InvocationContext } from '../lib/validation.ts';

const listId = '(?:demo|example|[a-f\\d]{8}-[a-f\\d]{4}-[a-f\\d]{4}-[a-f\\d]{4}-[a-f\\d]{12})';
const validId = new RegExp('^' + listId + '$');
const listRoute = new RegExp('^/lists/(' + listId + ')(?:/(history|order)|/(wishes)(?:/([a-z0-9-]{1,36})(?:/(reserve|view|outbound))?)?)?$');

function queryParams(query = '') {
  const params = new Map<string, string>();
  try {
    for (const part of query.split('&')) {
      if (!part) continue;
      const [key, ...values] = part.split('=');
      if (!params.has(key)) params.set(key, decodeURIComponent(values.join('=').replace(/\+/g, ' ')));
    }
  } catch {
    fail(400, 'Некорректный параметр запроса.');
  }
  return params;
}

export default async function wishlist(payload: unknown, ctx?: InvocationContext) {
  const user = verifiedActor(ctx);
  const request = fields(payload);
  if (request.v !== 1 || typeof request.method !== 'string' || typeof request.path !== 'string') {
    fail(400, 'Неподдерживаемый запрос.');
  }
  const { method } = request;
  const [path, query] = request.path.split('?');
  const params = queryParams(query);
  const body = () => request.body === undefined ? {} : fields(request.body);
  if (path === '/home' && method === 'GET') {
    const home: HomeResponse = await homeLists(user);
    const include = params.get('include');
    if (include === 'list' || include === 'history') {
      const requested = params.get('list');
      const id = requested ?? home.lists[0]?.id ?? example.id;
      if (!validId.test(id)) fail(404, 'Страница не найдена.');
      home.selected = await getList(id, user, requested !== undefined);
    }
    return home;
  }
  if (path === '/lists' && method === 'POST') return createList(user, body());
  const match = listRoute.exec(path);
  if (!match) fail(404, 'Страница не найдена.');
  const [, id, section, wishes, wishId, action] = match;
  if (section === 'order') {
    if (method === 'PUT') return reorderWishes(id, user, body());
  } else if (section === 'history') {
    if (method === 'GET') return history(id, user, params.get('before'), params.get('actor'));
  } else if (action === 'reserve') {
    if (method === 'PUT') return reserve(id, wishId, user, body());
    if (method === 'DELETE') return reserve(id, wishId, user, null);
  } else if (action) {
    if (method === 'POST') return visit(id, wishId, user, action === 'view' ? 'wish_view' : 'outbound');
  } else if (wishId) {
    if (method === 'PATCH') return changeWish(id, user, wishId, body());
    if (method === 'DELETE') return changeWish(id, user, wishId, null);
  } else if (wishes) {
    if (method === 'POST') return changeWish(id, user, undefined, body());
  } else {
    if (method === 'GET') return getList(id, user, params.get('record') !== '0');
    if (method === 'PATCH') return editList(id, user, body());
    if (method === 'DELETE') return deleteList(id, user);
  }
  return fail(405, 'Действие недоступно.');
}
