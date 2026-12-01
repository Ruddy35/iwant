<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../../shared/Icon.svelte';
  import WishPhoto from '../wishlists/WishPhoto.svelte';
  import { importPreviewImage, linkPreview, uploadPreviewImage } from './preview-client.ts';
  import type { ImagePreview } from './preview-client.ts';
  import type { EditorForm, LinkPreview } from '../../shared/types.ts';

  interface Props {
    form: EditorForm;
    originalUrl?: string;
    busy: boolean;
  }

  let { form = $bindable(), originalUrl, busy = $bindable(false) }: Props = $props();

  let suggestion = $state<LinkPreview | null>(null);
  let checking = $state(false);
  let notice = $state('');
  let imageError = $state('');
  let customUrl = $state('');
  let showUrlInput = $state(false);
  let request = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let mounted = true;
  let imageSuppressed = false;
  let failedFile = $state<File | null>(null);

  function validUrl(value?: string) {
    if (!value) return '';
    try {
      const url = new URL(value.trim());
      if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return url.href;
    } catch {
      // An incomplete or invalid URL stays in the field for normal form validation.
    }
    return '';
  }

  const targetUrl = $derived(validUrl(form.url));
  const suggestedTitle = $derived(suggestion?.title?.trim().slice(0, 120) || '');
  const suggestedImage = $derived(suggestion?.image || '');

  async function refresh(url: string, automatic: boolean) {
    clearTimeout(timer);
    const current = ++request;
    checking = true;
    notice = '';
    try {
      const result = await linkPreview(url);
      if (current !== request || !mounted) return;
      if (!form.title?.trim() && result.title) form.title = result.title.trim().slice(0, 120);
      if (!form.image && !imageSuppressed && !busy && result.image) form.image = result.image;
      suggestion = result;
      if (!result.image) notice = 'Фото по ссылке не найдено.';
    } catch {
      if (current !== request || !mounted) return;
      suggestion = null;
      if (!automatic) notice = 'Не удалось обновить превью.';
    } finally {
      if (current === request && mounted) checking = false;
    }
  }

  $effect(() => {
    const url = targetUrl;
    request++;
    suggestion = null;
    notice = '';
    checking = false;
    if (!url || url === validUrl(originalUrl)) return;
    timer = setTimeout(() => {
      if (!form.image && !imageSuppressed && !busy) refresh(url, true);
    }, 650);
    return () => clearTimeout(timer);
  });

  onDestroy(() => {
    mounted = false;
    clearTimeout(timer);
  });

  async function setImage(load: () => Promise<ImagePreview>, file?: File) {
    if (busy) return;
    busy = true;
    imageError = '';
    failedFile = null;
    try {
      const result = await load();
      if (!mounted) return;
      if (!result.image) throw new Error('Не удалось получить фото по ссылке.');
      applyImage(result.image);
      customUrl = '';
      showUrlInput = false;
    } catch (error) {
      if (mounted) {
        imageError = error instanceof Error ? error.message : 'Не удалось загрузить фото.';
        failedFile = file || null;
      }
    } finally {
      if (mounted) busy = false;
    }
  }

  function upload(event: Event & { currentTarget: HTMLInputElement }) {
    const { files } = event.currentTarget;
    const file = files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    uploadFile(file);
  }

  function uploadFile(file: File) {
    return setImage(() => uploadPreviewImage(file), file);
  }

  function applyImage(image: string) {
    form.image = image;
    imageSuppressed = !image;
    imageError = '';
    failedFile = null;
    if (!image) suggestion = null;
  }
</script>

<div class="url-field">
  <label><span>Ссылка на подарок <span class="field-option" aria-hidden="true">· необязательно</span></span>
    <input aria-label="Ссылка на подарок" type="url" maxlength="2000" placeholder="https://" aria-describedby="url-hint" bind:value={form.url} />
  </label>
  <p id="url-hint">Подставим название и фото, если магазин их отдаст.</p>
</div>
<div class="preview-editor">
  <div class="preview-heading">
    <strong>Фото подарка</strong>
    {#if targetUrl}
      <button type="button" class="text-button refresh-preview" onclick={() => refresh(targetUrl, false)} disabled={checking || busy}>
        {checking ? 'Проверяем…' : 'Обновить превью'}
      </button>
    {/if}
  </div>
  <div class="preview-row">
    <div class="wish-image preview-photo" class:empty-photo={!form.image} aria-label="Текущее фото">
      <WishPhoto image={form.image} loading="eager" sizes="112px" />
      {#if !form.image}<span>Нет фото</span>{/if}
    </div>
    <div class="preview-controls">
      <label class="button outline upload-photo">
        <Icon name="plus" size={17} /> {form.image ? 'Заменить фото' : 'Загрузить фото'}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={busy} onchange={upload} />
      </label>
      <button type="button" class="text-button" aria-expanded={showUrlInput} onclick={() => showUrlInput = !showUrlInput} disabled={busy}>По ссылке</button>
      {#if form.image}
        <button type="button" class="text-button destructive" onclick={() => applyImage('')} disabled={busy}>Убрать фото</button>
      {/if}
    </div>
  </div>

  {#if showUrlInput}
    <div class="image-url">
      <label>Ссылка на фото<input type="text" inputmode="url" maxlength="2000" placeholder="https://…" bind:value={customUrl} /></label>
      <button type="button" class="button outline" onclick={() => setImage(() => importPreviewImage(validUrl(customUrl)))} disabled={!validUrl(customUrl) || busy}>Добавить</button>
    </div>
  {/if}
  {#if busy}<p class="preview-status" role="status">Загружаем фото…</p>{/if}
  {#if notice}<p class="preview-status" role="status">{notice}</p>{/if}
  {#if imageError}
    <div class="form-error">
      <p role="alert">{imageError}</p>
      {#if failedFile}<button type="button" class="text-button" onclick={() => failedFile && uploadFile(failedFile)}>Повторить загрузку</button>{/if}
    </div>
  {/if}
  {#if (suggestedImage && suggestedImage !== form.image) || (suggestedTitle && suggestedTitle !== form.title)}
    <div class="preview-suggestion">
      {#if suggestedImage && suggestedImage !== form.image}
        <div class="wish-image candidate-thumbnail" aria-label="Фото из ссылки">
          <WishPhoto image={suggestedImage} loading="eager" />
        </div>
        <button type="button" class="text-button" onclick={() => applyImage(suggestedImage)} disabled={busy}>Применить фото</button>
      {/if}
      {#if suggestedTitle && suggestedTitle !== form.title}
        <button type="button" class="text-button suggested-title" onclick={() => form.title = suggestedTitle}>Подставить «{suggestedTitle}»</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .url-field, .preview-editor { display: grid; gap: 10px; }
  #url-hint, .preview-status { margin: 0; font-size: 13px; line-height: 1.45; color: var(--muted); }
  .preview-heading, .preview-suggestion { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .preview-heading { justify-content: space-between; }
  .preview-heading strong { font-size: 13px; font-weight: 600; }
  .refresh-preview { font-size: 13px; min-height: 44px; }
  .preview-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 14px; align-items: start; }
  .preview-row .preview-photo { width: 100%; aspect-ratio: 4/5; border-radius: var(--r-photo, 12px); }
  .preview-row .empty-photo { border: 1px dashed var(--line-strong, var(--line)); background: var(--surface); align-content: center; gap: 6px; font-size: 12px; }
  .preview-controls { min-width: 0; display: grid; gap: 6px; justify-items: start; }
  .preview-controls .text-button { text-align: left; min-height: 44px; font-size: 14px; }
  .image-url { display: flex; gap: 8px; align-items: end; flex-wrap: wrap; }
  .image-url label { flex: 1 1 12rem; }
  label.upload-photo { position: relative; display: inline-flex; justify-content: flex-start; align-items: center; min-height: 44px; padding: 8px 12px; cursor: pointer; border-radius: var(--r-btn); }
  .upload-photo:focus-within { outline: 2px solid var(--focus); outline-offset: 3px; }
  .upload-photo input { position: absolute; width: 1px; height: 1px; opacity: 0; padding: 0; }
  .preview-suggestion { padding: 10px; background: var(--surface); border-radius: var(--r-photo, 14px); }
  .suggested-title { text-align: left; overflow-wrap: anywhere; }
  .candidate-thumbnail { flex: 0 0 64px; width: 64px; aspect-ratio: 4/5; border-radius: var(--r-field, 10px); }
  :global(:root[data-design='brut']) .preview-heading strong { font: 500 11px/1.5 var(--mono); text-transform: uppercase; letter-spacing: .03em; }
  :global(:root[data-design='brut']) .preview-row { gap: 0; border: var(--bw, 1.5px) solid var(--line); align-items: stretch; background: var(--surface); }
  :global(:root[data-design='brut']) .preview-row .preview-photo { min-height: 140px; height: 100%; aspect-ratio: auto; border: 0; border-right: var(--bw, 1.5px) solid var(--line); }
  :global(:root[data-design='brut']) .empty-photo { background: repeating-linear-gradient(135deg, var(--surface) 0 9px, var(--surface-2, var(--line)) 9px 10px); font: 10px var(--mono); text-transform: uppercase; }
  :global(:root[data-design='brut']) .preview-controls { padding: 10px; }
  :global(:root[data-design='brut']) .preview-suggestion { border: var(--bw, 1.5px) solid var(--line); }
  @media (max-width: 360px) { .preview-row { grid-template-columns: 92px minmax(0, 1fr); } }
</style>
