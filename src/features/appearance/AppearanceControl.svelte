<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '../../shared/Icon.svelte';
  import { cloudBuild, serverlessCall } from '../../platform/serverless.ts';
  import { inTelegram } from '../../platform/telegram.ts';
  import { applyAppearance, layouts, palettes, readAppearance, storeAppearance } from './preferences.ts';
  import type { Appearance, AppearanceStatus, Look, Tone } from './preferences.ts';
  import './appearance.css';

  const initial = readAppearance();
  const connected = cloudBuild && inTelegram;
  const endpoint = 'wishlistAppearance';
  let stored = $state<Appearance>(initial.appearance);
  let look = $state<Look>(initial.appearance.look);
  let tone = $state<Tone | null>(initial.appearance.tone);
  let autoAvailable = $state(false);
  let askIdentity = $state(false);
  let dialog = $state<HTMLDialogElement>();
  let loading = $state(false);
  let changed = false;
  let error = $state('');

  onMount(() => {
    if (!connected || initial.override) return;
    const controller = new AbortController();
    void serverlessCall<AppearanceStatus>(endpoint, { action: 'get' }, controller.signal).then(result => {
      if (changed || controller.signal.aborted) return;
      autoAvailable = result.autoAvailable;
      if (result.tone) remember(result);
      else if (!stored.tone && !document.querySelector('dialog[open]')) open(true);
    }).catch(() => {
      if (!controller.signal.aborted && !stored.tone && !document.querySelector('dialog[open]')) open(true);
    });
    return () => controller.abort();
  });

  function open(firstLaunch = false) {
    if (dialog?.open) return;
    look = stored.look;
    tone = stored.tone;
    askIdentity = firstLaunch;
    error = '';
    dialog?.showModal();
  }

  function preview(nextLook: Look, nextTone: Tone | null) {
    changed = true;
    look = nextLook;
    tone = nextTone;
    applyAppearance({ look, tone });
  }

  function remember(appearance: Appearance) {
    stored = { look: appearance.look, tone: appearance.tone };
    storeAppearance(stored);
    applyAppearance(stored);
  }

  function close() {
    dialog?.close();
  }

  async function requestAppearance(data: object) {
    const request = new AbortController();
    const timer = setTimeout(() => request.abort(), 12_000);
    try {
      return await serverlessCall<AppearanceStatus>(endpoint, data, request.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (loading || !tone) return;
    changed = true;
    const selection = { look, tone };
    error = '';
    if (!connected) {
      remember(selection);
      close();
      return;
    }
    loading = true;
    try {
      remember(await requestAppearance({ action: 'set', ...selection }));
      autoAvailable = false;
      close();
    } catch {
      error = 'Оформление сохранено на этом устройстве.';
      remember(selection);
    } finally {
      loading = false;
    }
  }

  async function suggest() {
    if (loading || !autoAvailable) return;
    changed = true;
    loading = true;
    error = '';
    try {
      const result = await requestAppearance({
        action: 'suggest', consent: 'profile-appearance-v1',
      });
      autoAvailable = false;
      if (result.tone) {
        remember({ look, tone: result.tone });
        if (look !== result.look) {
          await requestAppearance({ action: 'set', look, tone: result.tone }).catch(() => {});
        }
        close();
      } else {
        askIdentity = true;
        error = 'JEV не смог уверенно подобрать палитру. Выбери вручную.';
      }
    } catch {
      askIdentity = true;
      error = 'Автоподбор недоступен. Выбери палитру вручную.';
    } finally {
      loading = false;
    }
  }
</script>

<button class="button outline appearance-trigger" aria-label="Оформление" type="button" onclick={() => open()}>
  <Icon name="palette" size={19} />
</button>

<dialog class="appearance-dialog" bind:this={dialog} aria-labelledby="appearance-title"
  onclose={() => applyAppearance(stored)} oncancel={event => { if (loading) event.preventDefault(); }}>
  <form onsubmit={save}>
    <header class="appearance-heading">
      <h2 id="appearance-title">{askIdentity ? 'Выбери оформление' : 'Оформление'}</h2>
      <button class="button outline appearance-trigger" aria-label="Закрыть" type="button" onclick={close} disabled={loading}>
        <Icon name="close" size={18} />
      </button>
    </header>
    <fieldset disabled={loading}>
      <legend>{askIdentity ? 'Какой вариант тебе подходит?' : 'Палитра'}</legend>
      <div class="palette-options">
        {#each palettes as option}
          <button type="button" class="appearance-option palette-option" data-palette={option.id}
            aria-pressed={tone === option.id} onclick={() => preview(look, option.id)}>
            <span aria-hidden="true"></span>
            <strong>{askIdentity ? option.identity : option.label}</strong>
            {#if askIdentity}<small>{option.label}</small>{/if}
          </button>
        {/each}
      </div>
    </fieldset>
    <fieldset disabled={loading}>
      <legend>Макет</legend>
      <div class="layout-options">
        {#each layouts as layout}
          <button type="button" class="appearance-option layout-option" aria-pressed={look === layout.id}
            data-preview={layout.id} onclick={() => preview(layout.id, tone)}>
            <span aria-hidden="true"><i></i><i></i><i></i></span>{layout.label}
          </button>
        {/each}
      </div>
    </fieldset>
    {#if autoAvailable && !stored.tone}
      <p class="appearance-privacy">Для автоподбора IWant один раз передаст TypeSafe имя, аватар и описание из Telegram, если они доступны.</p>
    {/if}
    {#if error}<p class="appearance-feedback" role="status">{error}</p>{/if}
    <footer class="appearance-actions">
      {#if autoAvailable && !stored.tone}
        <button class="button outline" type="button" onclick={suggest} disabled={loading}>Подобрать с JEV</button>
      {/if}
      <button class="button primary" type="submit" disabled={loading || !tone}>{loading ? 'Подожди…' : 'Готово'}</button>
    </footer>
  </form>
</dialog>
