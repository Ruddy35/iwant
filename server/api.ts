import type { IncomingMessage, ServerResponse } from 'node:http';
import { demo, demos, example } from '../src/features/wishlists/demo.ts';
import type { HomeResponse } from '../src/shared/types.ts';
import { getActivity } from './activity.ts';
import { botUsername, getUser, uuidPattern } from './auth.ts';
import { HttpError, readJson, send } from './http.ts';
import {
  addWish, createList, deleteList, deleteWish, editList, editWish,
  getList, getLists, ownList, recordWishVisit, reorderWishes, reserveWish,
} from './lists.ts';
import { getLinkPreview, savePreviewImage, uploadPreviewImage } from './previews.ts';

const listIdPattern = `demo|example|${uuidPattern}`;
const validListId = new RegExp(`^(?:${listIdPattern})$`);
const listRoute = new RegExp(`^/api/lists/(${listIdPattern})(?:/(history|order)|/(wishes)(?:/([a-z0-9-]{1,36})(?:/(reserve|view|outbound))?)?)?$`);

export async function routeApi(req: IncomingMessage, res: ServerResponse, path: string, search: URLSearchParams) {
  const user = getUser(req, res);
  const method = req.method;
  if (path === '/api/home' && method === 'GET') {
    const lists = getLists(user);
    const response: HomeResponse = { lists, demo, demos, botUsername };
    const include = search.get('include');
    if (include === 'list' || include === 'history') {
      const requested = search.get('list');
      const id = requested ?? lists[0]?.id ?? example.id;
      if (!validListId.test(id)) throw new HttpError(404, 'Страница не найдена.');
      response.selected = getList(id, user, requested !== null);
    }
    return send(res, response);
  }
  if (path === '/api/lists' && method === 'POST') {
    return send(res, createList(user, await readJson(req)), 201);
  }
  if (path === '/api/previews' && method === 'POST') {
    const { url, kind } = await readJson(req);
    const result = kind === 'image' ? { image: await savePreviewImage(url) } : await getLinkPreview(url);
    return send(res, result);
  }
  if (path === '/api/previews/upload' && method === 'POST') {
    return send(res, { image: await uploadPreviewImage(req) });
  }
  const match = listRoute.exec(path);
  if (!match) throw new HttpError(404, 'Страница не найдена.');
  const [, id, section, wishes, wishId, action] = match;

  if (section === 'order') {
    if (method === 'PUT') return send(res, reorderWishes(id, user, await readJson(req, { maxBytes: 1024 * 1024 })));
  } else if (section === 'history') {
    if (method === 'GET') {
      ownList(id, user);
      return send(res, getActivity(id, { before: search.get('before'), actor: search.get('actor') }));
    }
  } else if (action === 'reserve') {
    if (method === 'PUT') return send(res, reserveWish(id, wishId, user, await readJson(req, { optional: true })));
    if (method === 'DELETE') return send(res, reserveWish(id, wishId, user, null));
  } else if (action) {
    if (method === 'POST') return send(res, recordWishVisit(id, wishId, user, action === 'view' ? 'wish_view' : 'outbound'));
  } else if (wishId) {
    if (method === 'PATCH') return send(res, await editWish(id, wishId, user, await readJson(req)));
    if (method === 'DELETE') return send(res, deleteWish(id, wishId, user));
  } else if (wishes) {
    if (method === 'POST') return send(res, await addWish(id, user, await readJson(req)));
  } else {
    if (method === 'GET') return send(res, getList(id, user, search.get('record') !== '0'));
    if (method === 'PATCH') return send(res, editList(id, user, await readJson(req)));
    if (method === 'DELETE') return send(res, deleteList(id, user));
  }
  throw new HttpError(405, 'Действие недоступно.');
}
