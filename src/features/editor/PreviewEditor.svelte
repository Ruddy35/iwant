<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { EditorForm } from '../../shared/types.ts';
  import GiftPhoto from '../wishlists/GiftPhoto.svelte';
  import EditorNotice from './EditorNotice.svelte';
  import { importPreviewImage, linkPreview, uploadPreviewImage, type ImagePreview } from './preview-client.ts';

  interface Props {
    form: EditorForm;
    originalUrl?: string;
    busy: boolean;
    onPreviewTitle: (title: string) => void;
  }

  let { form = $bindable(), originalUrl, busy = $bindable(false), onPreviewTitle }: Props = $props();
  let productInput: HTMLInputElement;
  let fileInput: HTMLInputElement;
  let urlError = $state('');
  let checking = $state(false);
  let found = $state(false);
  let previewNotice = $state('');
  let candidate = $state('');
  let imageRemoved = $state(false);
  let showUrlInput = $state(false);
  let customUrl = $state('');
  let customError = $state('');
  let uploadError = $state('');
  let failedFile = $state<File | null>(null);
  let timer: ReturnType<typeof setTimeout>;
  let request = 0;
  let attempted = '';
  let mounted = true;

  function httpUrl(value?: string) {
    if (!value) return '';
    try {
      const url = new URL(value.trim());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return url.href;
    } catch { /* Keep incomplete URLs in the input while typing. */ }
    return '';
  }

  export function validate() {
    if (!form.url?.trim() || httpUrl(form.url)) return true;
    urlError = 'Похоже, это не ссылка. Исправь или очисти поле';
    productInput.focus();
    return false;
  }

  function changeUrl(value: string) {
    form.url = value;
    clearTimeout(timer);
    request++;
    attempted = candidate = previewNotice = urlError = '';
    checking = found = false;
    timer = setTimeout(() => refresh(), 700);
  }

  async function refresh(force = false) {
    clearTimeout(timer);
    if (!form.url?.trim()) return;
    const url = httpUrl(form.url);
    if (!url) {
      urlError = 'Похоже, это не ссылка. Начни с https://';
      return;
    }
    if (!force && (attempted === url || url === httpUrl(originalUrl))) return;
    attempted = url;
    const current = ++request;
    checking = true;
    candidate = previewNotice = urlError = '';
    found = false;
    try {
      const result = await linkPreview(url);
      if (!mounted || current !== request) return;
      const title = result.title?.trim().slice(0, 120);
      if (title && !form.title?.trim()) {
        form.title = title;
        onPreviewTitle(title);
      }
      if (result.image) {
        if (!form.image && !imageRemoved && !busy) form.image = result.image;
        else if (result.image !== form.image) candidate = result.image;
        found = true;
      } else {
        previewNotice = title ? 'По ссылке нашлось только название. Фото добавь сам — или сохрани без него.' : 'Сайт магазина не отдаёт данные. Заполни поля вручную — сохранить можно и так.';
      }
    } catch {
      if (mounted && current === request) previewNotice = 'Превью не загрузилось. Можно повторить или сохранить желание вручную.';
    } finally {
      if (mounted && current === request) checking = false;
    }
  }

  function applyImage(image: string) {
    form.image = image;
    imageRemoved = !image;
    if (image === candidate) candidate = '';
    uploadError = customError = '';
    failedFile = null;
  }

  async function setImage(load: () => Promise<ImagePreview>, file?: File) {
    if (busy) return;
    busy = true;
    customError = uploadError = '';
    failedFile = null;
    try {
      const result = await load();
      if (!mounted) return;
      if (!result.image) throw new Error('Картинка по этой ссылке не открывается');
      applyImage(result.image);
      customUrl = '';
      showUrlInput = false;
    } catch (error) {
      if (!mounted) return;
      if (file) {
        uploadError = error instanceof Error ? error.message : 'Фото не загрузилось. Файл на месте — попробуй ещё раз.';
        failedFile = file;
      } else {
        customError = error instanceof Error ? error.message : 'Картинка по этой ссылке не открывается';
      }
    } finally {
      if (mounted) busy = false;
    }
  }

  function uploadFile(file?: File | null) {
    if (file) void setImage(() => uploadPreviewImage(file), file);
  }

  function importPhoto() {
    const url = httpUrl(customUrl);
    if (!url) {
      customError = 'Вставь ссылку на картинку';
      return;
    }
    void setImage(() => importPreviewImage(url));
  }

  onDestroy(() => {
    mounted = false;
    clearTimeout(timer);
  });
</script>

<div class="field">
  <label for="product-url">Ссылка на товар <span class="opt">· необязательно</span></label>
  <input class="input" id="product-url" type="url" inputmode="url" autocomplete="off" maxlength="2000" placeholder="https://" value={form.url || ''}
    bind:this={productInput} oninput={(event) => changeUrl(event.currentTarget.value)} onblur={() => refresh()}
    aria-invalid={!!urlError} aria-describedby={urlError ? 'product-url-error' : 'product-url-hint'} />
  <span class="hint" id="product-url-hint">Подставим название и фото, если магазин их отдаст.</span>
  {#if urlError}<span class="err" id="product-url-error">{urlError}</span>{/if}
</div>

<div class="field" role="group" aria-label="Фото">
  <span class="label">Фото</span>
  <div class="photo-box">
    <GiftPhoto image={form.image} eager sizes="112px" emptyLabel={busy ? 'Загрузка…' : 'Нет фото'} />
    <div class="stack photo-box__side">
      <button type="button" class="btn btn--secondary btn--sm" onclick={() => fileInput.click()} disabled={busy} aria-busy={busy}>
        {busy ? 'Загружаем…' : form.image ? 'Заменить файлом' : 'Загрузить фото'}
      </button>
      <button type="button" class="btn btn--text btn--sm" aria-expanded={showUrlInput} disabled={busy}
        onclick={() => { showUrlInput = !showUrlInput; customError = ''; }}>Ссылка на фото</button>
      {#if form.image}
        <button type="button" class="btn btn--danger btn--sm" onclick={() => applyImage('')} disabled={busy}>Убрать фото</button>
      {/if}
    </div>
  </div>
  <input type="file" class="sr-only" tabindex="-1" aria-label="Файл изображения" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" bind:this={fileInput}
    disabled={busy} onchange={(event) => { uploadFile(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
  {#if checking}
    <p class="hint preview-status" role="status">Ищем товар по ссылке…</p>
  {:else if previewNotice}
    <EditorNotice message={previewNotice}>
      <button type="button" class="btn btn--secondary btn--sm" onclick={() => refresh(true)}>Повторить поиск</button>
    </EditorNotice>
  {:else if found}
    <p class="hint preview-status preview-success" role="status">✓ Нашли по ссылке. Цену и заметку добавь сам.</p>
  {:else if originalUrl && httpUrl(form.url) === httpUrl(originalUrl)}
    <div><button type="button" class="btn btn--text btn--sm" onclick={() => refresh(true)}>Обновить превью</button></div>
  {/if}
  {#if uploadError}
    <EditorNotice message={uploadError}>
      <button type="button" class="btn btn--secondary btn--sm" onclick={() => uploadFile(failedFile)} disabled={busy}>Повторить</button>
    </EditorNotice>
  {/if}
  {#if showUrlInput}
    <div class="field">
      <label for="photo-url">Ссылка на картинку</label>
      <div class="row photo-url-row">
        <input class="input" id="photo-url" type="url" inputmode="url" maxlength="2000" placeholder="https://…/photo.jpg" bind:value={customUrl}
          disabled={busy} aria-invalid={!!customError} aria-describedby={customError ? 'photo-url-error' : undefined}
          oninput={() => customError = ''} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); importPhoto(); } }} />
        <button type="button" class="btn btn--secondary" disabled={busy} onclick={importPhoto}>Применить</button>
      </div>
      {#if customError}<span class="err" id="photo-url-error" role="alert">{customError}</span>{/if}
    </div>
  {/if}
  {#if candidate && candidate !== form.image}
    <div class="candidate" role="group" aria-label="Фото со страницы товара">
      <GiftPhoto image={candidate} eager sizes="80px" />
      <div class="candidate__body stack">
        <span>{imageRemoved ? 'По ссылке есть фото. Ты его убирал — вернуть?' : 'По ссылке нашлось другое фото. Твоё остаётся, пока не применишь.'}</span>
        <div class="row">
          <button type="button" class="btn btn--accent-outline btn--sm" onclick={() => applyImage(candidate)} disabled={busy}>Применить фото</button>
          <button type="button" class="btn btn--text btn--sm" onclick={() => candidate = ''}>Не нужно</button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .photo-box__side { gap: 8px; }
  .photo-box__side button { justify-content: flex-start; }
  .preview-status { margin: 0; }
  .preview-success { color: var(--ok); }
  .photo-url-row { flex-wrap: nowrap; }
  .photo-url-row input { min-width: 0; }
  .candidate__body { gap: 6px; font-size: 13px; }
</style>
