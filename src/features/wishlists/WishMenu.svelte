<script lang="ts">
  import { onMount } from 'svelte';
  import type { ModalType, Wish } from '../../shared/types.ts';

  let { wish, onClose, onOpen }: {
    wish: Wish; onClose: () => void; onOpen: (type: ModalType, wish: Wish) => void;
  } = $props();
  let dialog: HTMLDialogElement;
  let next: ModalType | undefined;

  onMount(() => {
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  });

  function close(type?: ModalType) {
    next = type;
    dialog.close();
  }

  function afterClose() {
    const selected = wish;
    const action = next;
    onClose();
    if (action && selected) onOpen(action, selected);
  }
</script>

<dialog class="scrim" aria-labelledby="wish-menu-title" bind:this={dialog}
  onclose={afterClose}
  onclick={event => { if (event.target === dialog) close(); }}>
  <div class="sheet">
    <h2 id="wish-menu-title">{wish.title}</h2>
    <div class="sheet__actions">
      <button type="button" class="btn btn--block btn--secondary" onclick={() => close('details')}>Открыть</button>
      <button type="button" class="btn btn--block btn--secondary" onclick={() => close('wish')}>Изменить</button>
      <button type="button" class="btn btn--block btn--danger" onclick={() => close('deleteWish')}>Удалить</button>
      <button type="button" class="btn btn--block btn--text" onclick={() => close()}>Закрыть</button>
    </div>
  </div>
</dialog>

<style>
  dialog.scrim { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding-inline: 0; padding-bottom: 0; border: 0; color: inherit; }
  dialog:not([open]) { display: none; }
  dialog::backdrop { background: transparent; }
</style>
