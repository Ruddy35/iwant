import { cloudBuild, serverlessCall } from './serverless.ts';

const ids = /^\/api\/previews\/images\/([a-f0-9]{64})$/;
const cache = new Map<string, Promise<Blob>>();

export function isPrivatePhoto(image: string) {
  return cloudBuild && ids.test(image);
}

function previewBlob(id: string) {
  const previous = cache.get(id);
  if (previous) return previous;
  const task = serverlessCall<{ data: string; mediaType: string }>('wishlistPreview', { kind: 'read', id })
    .then(result => {
      if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(result.mediaType) || result.data.length > 262_144) {
        throw new Error('Неподдерживаемое изображение.');
      }
      const pixels = Uint8Array.from(atob(result.data), char => char.charCodeAt(0));
      return new Blob([pixels], { type: result.mediaType });
    })
    .catch(error => {
      cache.delete(id);
      throw error;
    });
  if (cache.size >= 12) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(id, task);
  return task;
}

export function loadPrivatePhoto(node: HTMLImageElement, { path, eager }: { path: string; eager: boolean }) {
  let active = true;
  let source = '';
  const id = ids.exec(path)?.[1];
  function load() {
    if (!id) return;
    void previewBlob(id).then(blob => {
      if (!active) return;
      source = URL.createObjectURL(blob);
      node.src = source;
      node.hidden = false;
    }).catch(() => {});
  }

  let observer: IntersectionObserver | undefined;
  if (eager || !node.parentElement || typeof IntersectionObserver === 'undefined') load();
  else {
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer?.disconnect();
      load();
    }, { rootMargin: '140px' });
    observer.observe(node.parentElement);
  }

  return {
    destroy() {
      active = false;
      observer?.disconnect();
      if (source) URL.revokeObjectURL(source);
    },
  };
}
