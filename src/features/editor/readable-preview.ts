const readLimit = 192 * 1024;
const imageInputLimit = 5 * 1024 * 1024;
const storedImageLimit = 192 * 1024;
const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

function publicPreviewUrl(input: string, base?: string) {
  const url = new URL(input, base);
  const domain = url.hostname;
  if (url.protocol !== 'https:' || url.username || url.password || url.port
    || !/^[a-z\d.-]+\.[a-z][a-z\d-]*$/i.test(domain)
    || /(?:^|\.)(?:localhost|local|internal|test|invalid|home\.arpa)$/i.test(domain)) {
    throw new Error('Превью доступно для открытых HTTPS-ссылок.');
  }
  return url;
}

async function getBytes(url: URL, expected: (type: string) => boolean, limit: number, truncate = false) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const response = await fetch(url, {
      mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal,
    });
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
    if (!response.ok || !response.body || !expected(type)
      || !truncate && Number(response.headers.get('content-length')) > limit) {
      throw new Error('Содержимое ссылки недоступно.');
    }
    const reader = response.body.getReader();
    const bytes = new Uint8Array(limit);
    let offset = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return { bytes: bytes.subarray(0, offset), type };
      const next = chunk.value.subarray(0, limit - offset);
      bytes.set(next, offset);
      offset += next.length;
      if (truncate && offset === limit) return { bytes, type };
      if (next.length !== chunk.value.length) throw new Error('Изображение должно весить до 5 МБ.');
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function decodeText(value: string) {
  // Only entity decoding is needed. Never give a remote document to an HTML parser.
  const entities: Record<string, string> = { amp: '&', quot: '"', apos: "'", gt: '>', lt: '<', nbsp: ' ' };
  return value.replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (match, key: string) => {
    if (!key.startsWith('#')) return entities[key.toLowerCase()] ?? match;
    const point = /^#x/i.test(key) ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
  }).replace(/\s+/g, ' ').trim();
}

function extract(head: string) {
  const meta = new Map<string, string>();
  for (const [, attributes] of head.matchAll(/<meta\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
    const values = new Map<string, string>();
    for (const [, name, double, single, bare] of attributes.matchAll(/([^\s=/'<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      values.set(name.toLowerCase(), decodeText(double ?? single ?? bare ?? ''));
    }
    const key = (values.get('property') || values.get('name'))?.toLowerCase();
    const value = values.get('content');
    if (key && value && !meta.has(key)) meta.set(key, value);
  }
  const title = head.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || '';
  return {
    title: (meta.get('og:title') || meta.get('twitter:title') || decodeText(title)).slice(0, 120),
    description: (meta.get('og:description') || meta.get('description') || '').slice(0, 600),
    image: meta.get('og:image:secure_url') || meta.get('og:image') || meta.get('twitter:image') || '',
  };
}

export async function readableLinkPreview(input: string) {
  const url = publicPreviewUrl(input);
  const page = await getBytes(url, type => type === 'text/html' || type === 'application/xhtml+xml', readLimit, true);
  const head = new TextDecoder().decode(page.bytes).split(/<\/head|<body\b/i)[0]
    .replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  const result = extract(head);
  return { ...result, image: result.image ? new URL(result.image, url).href : '' };
}

export async function readPreviewImage(input: string) {
  const result = await getBytes(publicPreviewUrl(input), type => imageTypes.includes(type), imageInputLimit);
  return new Blob([result.bytes], { type: result.type });
}

export async function toStoredPhoto(file: Blob): Promise<Blob> {
  if (!imageTypes.includes(file.type) || file.size > imageInputLimit) throw new Error('Выбери фото до 5 МБ.');
  if (file.size <= storedImageLimit) return file;

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context || !image.naturalWidth || !image.naturalHeight) throw new Error('Не удалось прочитать изображение.');
    for (const width of [768, 512, 360]) {
      const scale = Math.min(1, width / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/webp', 0.78));
      if (result && result.size <= storedImageLimit) return result;
    }
    throw new Error('Не удалось уменьшить фото. Выбери другое изображение.');
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function imageData(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
