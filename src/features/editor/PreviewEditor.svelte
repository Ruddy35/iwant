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

  async function setImage(load: () => Promise<ImagePreview>) {
    if (busy) return;
    busy = true;
    imageError = '';
    try {
      const result = await load();
      if (!mounted) return;
      if (!result.image) throw new Error('Не удалось получить фото по ссылке.');
      applyImage(result.image);
      customUrl = '';
      showUrlInput = false;
    } catch (error) {
      if (mounted) imageError = error instanceof Error ? error.message : 'Не удалось загрузить фото.';
    } finally {
      if (mounted) busy = false;
    }
  }

  function upload(event: Event & { currentTarget: HTMLInputElement }) {
    const { files } = event.currentTarget;
    const file = files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setImage(() => uploadPreviewImage(file));
  }

  function applyImage(image: string) {
    form.image = image;
    imageSuppressed = !image;
    imageError = '';
    if (!image) suggestion = null;
  }
</script>

<label>Ссылка на подарок<input type="url" maxlength="2000" placeholder="https://…" bind:value={form.url} /></label>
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
    <div class="wish-image preview-photo" aria-label="Текущее фото">
      <WishPhoto image={form.image} loading="eager" sizes="96px" />
    </div>
    <div class="preview-controls">
      <label class="button outline upload-photo">
        <Icon name="plus" size={17} /> Загрузить фото
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={busy} onchange={upload} />
      </label>
      <button type="button" class="text-button" onclick={() => showUrlInput = !showUrlInput} disabled={busy}>По ссылке</button>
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
  {#if imageError}<p class="form-error" role="alert">{imageError}</p>{/if}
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
  .preview-editor {
    display: grid;
    gap: 10px;
    padding: 14px;
    border-radius: var(--editor-radius);
    background: var(--editor-wash);
  }
  .preview-heading, .preview-row, .preview-suggestion { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .preview-heading { justify-content: space-between; gap: 3px 8px; }
  .preview-heading strong { font-size: .93rem; }
  .refresh-preview { font-size: .77rem; min-height: 32px; }
  .preview-photo { width: 78px; height: 78px; min-height: 0; flex: none; border-radius: 10px; overflow: hidden; background: var(--surface); color: var(--accent-dark); }
  .preview-controls { display: flex; flex: 1 1 130px; flex-wrap: wrap; align-items: center; gap: 2px 10px; }
  .preview-controls .text-button { font-size: .8rem; min-height: 34px; }
  .image-url { display: flex; gap: .5rem; align-items: end; flex-wrap: wrap; }
  .image-url label { flex: 1 1 12rem; }
  label.upload-photo { display: inline-flex; position: relative; cursor: pointer; padding-inline: 10px; background: var(--surface); border-color: var(--line); border-radius: var(--editor-radius); }
  .upload-photo:focus-within { outline: 2px solid currentColor; outline-offset: 3px; }
  .upload-photo input { position: absolute; width: 1px; height: 1px; opacity: 0; padding: 0; }
  .suggested-title { text-align: left; overflow-wrap: anywhere; }
  .candidate-thumbnail { flex: 0 0 3rem; width: 3rem; height: 3rem; border-radius: .4rem; overflow: hidden; }
  .preview-status { font-size: .875rem; color: var(--muted, inherit); margin: 0; }
</style>
