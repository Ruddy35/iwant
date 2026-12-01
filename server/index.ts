import { createServer } from 'node:http';
import { routeApi } from './api.ts';
import { HttpError, send, serveFile } from './http.ts';
import { servePreviewImage } from './previews.ts';

const port = Number(process.env.PORT || 4174);
createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    if (path.startsWith('/api/previews/images/') && await servePreviewImage(req, res, path)) return;
    if (path.startsWith('/api/')) await routeApi(req, res, path, url.searchParams);
    else await serveFile(req, res, path);
  } catch (error) {
    if (error instanceof HttpError) {
      await send(res, { message: error.message }, error.status);
    } else if (error instanceof URIError) {
      await send(res, { message: 'Некорректный адрес.' }, 400);
    } else {
      console.error(error);
      await send(res, { message: 'Что-то пошло не так.' }, 500);
    }
  }
}).listen(port, process.env.HOST || '0.0.0.0', () => {
  console.log(`Wishlist is listening at http://localhost:${port}`);
});
