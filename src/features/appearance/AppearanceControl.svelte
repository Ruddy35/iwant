<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../../shared/Icon.svelte';
  import { cloudBuild, serverlessCall } from '../../platform/serverless.ts';
  import { inTelegram } from '../../platform/telegram.ts';
  import { palettes, readTone, saveTone, type Tone } from './preferences.ts';
  import './appearance.css';

  let { open = $bindable(false) }: { open?: boolean } = $props();
  let dialog: HTMLDialogElement;
  let tone = $state(readTone());
  let autoAvailable = $state(false);
  let suggesting = $state(false);
  let feedback = $state('');
  let request: AbortController | undefined;

  function cancelRequest() {
    request?.abort();
    request = undefined;
    suggesting = false;
  }

  onDestroy(cancelRequest);

  function show() {
    if (dialog.open) return;
    cancelRequest();
    autoAvailable = false;
    feedback = '';
    dialog.showModal();
    open = true;
    if (cloudBuild && inTelegram) void fetchAppearance('get');
  }

  export function dismiss() {
    dialog.close();
  }

  function onClose() {
    if (dialog.open) return;
    cancelRequest();
    open = false;
  }

  function choose(value: Tone) {
    if (suggesting) {
      cancelRequest();
      autoAvailable = false;
    }
    feedback = '';
    tone = value;
    saveTone(value);
  }

  async function fetchAppearance(action: 'get' | 'suggest') {
    if (action === 'suggest' && (!autoAvailable || suggesting)) return;
    const current = request = new AbortController();
    const timeout = setTimeout(() => current.abort(), 30_000);
    suggesting = action === 'suggest';
    try {
      const result = await serverlessCall<{ autoAvailable: boolean; tone: 'rose' | 'blue' | null }>(
        'wishlistAppearance', action === 'suggest' ? { action, consent: 'profile-appearance-v1' } : { action }, current.signal,
      );
      if (request !== current || !dialog.open) return;
      autoAvailable = result.autoAvailable;
      if (action === 'suggest') {
        if (result.tone === 'rose' || result.tone === 'blue') {
          tone = result.tone;
          saveTone(tone);
          feedback = tone === 'rose' ? 'JEV выбрал палитру «Роза».' : 'JEV выбрал палитру «Индиго».';
        } else {
          feedback = 'JEV не смог подобрать палитру. Можно выбрать цвет вручную.';
        }
      }
    } catch {
      if (request !== current || !dialog.open) return;
      autoAvailable = false;
      feedback = 'Автоподбор недоступен. Можно выбрать цвет вручную.';
    } finally {
      clearTimeout(timeout);
      if (request === current) {
        request = undefined;
        suggesting = false;
      }
    }
  }
</script>

<button class="button outline appearance-trigger" type="button" aria-haspopup="dialog" onclick={show}>
  <Icon name="palette" size={19} />
  <span>Палитра</span>
</button>

<dialog class="appearance-dialog" bind:this={dialog} aria-labelledby="palette-title" closedby="any" onclose={onClose}>
  <header>
    <h2 id="palette-title">Палитра</h2>
    <button class="button outline palette-close" type="button" aria-label="Закрыть" onclick={dismiss}>
      <Icon name="close" size={18} />
    </button>
  </header>
  <div class="palette-options">
    {#each palettes as palette}
      <button type="button" class="button outline" aria-pressed={tone === palette.id} onclick={() => choose(palette.id)}>
        <span class="palette-swatch" data-palette={palette.id} aria-hidden="true"></span>{palette.label}
      </button>
    {/each}
  </div>
  {#if autoAvailable}
    <div class="palette-auto">
      <p id="palette-disclosure">Чтобы JEV подобрал палитру, IWant один раз передаст TypeSafe имя, аватар и описание из твоего профиля Telegram, если они доступны.</p>
      <button class="button outline" type="button" aria-describedby="palette-disclosure" disabled={suggesting}
        onclick={() => fetchAppearance('suggest')}>{suggesting ? 'Подбираем…' : 'Подобрать с JEV'}</button>
    </div>
  {/if}
  {#if feedback}<p class="palette-feedback" role="status">{feedback}</p>{/if}
</dialog>
