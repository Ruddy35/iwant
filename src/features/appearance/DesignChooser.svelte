<script lang="ts">
  import { onMount } from 'svelte';
  import type { Design } from './preferences.ts';

  let { onChoose, onDismiss }: { onChoose: (design: Design) => void; onDismiss: () => void } = $props();
  let dialog: HTMLDialogElement;
  let selection = $state<Design>('glam');

  onMount(() => {
    dialog.showModal();
    return () => dialog.close();
  });
</script>

<dialog bind:this={dialog} class="sheet design-chooser" aria-labelledby="design-title" oncancel={onDismiss}>
  <h2 id="design-title">Выбери оформление</h2>
  <p>Список откроется в нём, а выбор запомним.</p>
  <div class="chooser" role="radiogroup" aria-label="Оформление">
    <label class="choice">
      <input type="radio" name="design" value="glam" bind:group={selection} />
      <span class="thumb" aria-hidden="true">
        <span class="mini mini--glam">
          <span class="mini__t">День рождения</span>
          <span class="mini__g">
            {#each ['bag', 'mug'] as photo (photo)}
              <span class="mini__c"><span class="mini__p" style:background-image={'url(/demo/' + photo + '.jpg)'}></span><span class="mini__l"></span></span>
            {/each}
          </span>
          <span class="mini__b"></span>
        </span>
      </span>
      <span class="choice__name"><span class="choice__radio" aria-hidden="true"></span>Гламур</span>
    </label>
    <label class="choice">
      <input type="radio" name="design" value="brut" bind:group={selection} />
      <span class="thumb" aria-hidden="true">
        <span class="mini mini--brut">
          <span class="mini__t">День рождения</span>
          {#each ['bag', 'mug', 'camera'] as photo (photo)}
            <span class="mini__r"><span class="mini__p" style:background-image={'url(/demo/' + photo + '.jpg)'}></span><span class="mini__l"></span></span>
          {/each}
          <span class="mini__b"></span>
        </span>
      </span>
      <span class="choice__name"><span class="choice__radio" aria-hidden="true"></span>Брутализм</span>
    </label>
  </div>
  <div class="sheet__actions">
    <button type="button" class="btn btn--primary btn--lg" onclick={() => onChoose(selection)}>Открыть в этом оформлении</button>
  </div>
</dialog>

<style>
  .design-chooser {
    position: fixed;
    inset: auto 0 0;
    margin: 0 auto;
    border: 0;
    color: var(--text);
    max-height: calc(100dvh - var(--sa-top) - var(--csa-top) - 8px);
  }
  .design-chooser:not([open]) { display: none; }
  .design-chooser::backdrop { background: var(--scrim); }
  @container device (min-width: 720px) {
    .design-chooser { inset: 0; margin: auto; border-radius: var(--r-sheet); }
  }
</style>
