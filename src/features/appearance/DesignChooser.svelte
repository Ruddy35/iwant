<script lang="ts">
  import { onMount } from 'svelte';
  import { type Design } from './preferences.ts';

  let { onChoose, onDismiss }: { onChoose: (design: Design) => void; onDismiss: () => void } = $props();
  let dialog: HTMLDialogElement;
  let selection = $state<Design>('glam');

  onMount(() => {
    dialog.showModal();
    return () => dialog.close();
  });
</script>

<dialog bind:this={dialog} class="design-chooser" aria-labelledby="design-title" oncancel={onDismiss}>
  <h2 id="design-title">Выбери оформление</h2>
  <p>Список откроется в нём, а выбор запомним.</p>
  <div class="options" role="radiogroup" aria-label="Оформление">
    {#each ['glam', 'brut'] as design}
      <label>
        <input type="radio" name="design" value={design} bind:group={selection} />
        <span class="thumbnail" aria-hidden="true">
          <span class="mini" class:brut={design === 'brut'}>
            <span class="title">День рождения</span>
            <span class="cards">
              {#each (design === 'glam' ? ['bag', 'mug'] : ['bag', 'mug', 'camera']) as photo}
                <span class="card">
                  <span class="photo" style:background-image={'url(/demo/' + photo + '.jpg)'}></span>
                  <span class="line"></span>
                </span>
              {/each}
            </span>
            <span class="bar"></span>
          </span>
        </span>
        <span class="name"><span class="radio" aria-hidden="true"></span>{design === 'glam' ? 'Гламур' : 'Брутализм'}</span>
      </label>
    {/each}
  </div>
  <button type="button" class="button primary" onclick={() => onChoose(selection)}>Открыть в этом оформлении</button>
</dialog>

<style>
  .design-chooser {
    position: fixed;
    inset: auto 0 0;
    width: min(100%, 560px);
    max-width: 100%;
    max-height: calc(100dvh - var(--safe-top));
    overflow: auto;
    margin: 0 auto;
    padding: 22px calc(20px + var(--safe-right)) calc(20px + var(--safe-bottom)) calc(20px + var(--safe-left));
    border: 0;
    border-radius: var(--r-sheet) var(--r-sheet) 0 0;
    background: var(--canvas);
    color: var(--ink);
    font-family: var(--font-ui);
  }
  .design-chooser[open] { display: grid; gap: 16px; }
  .design-chooser::backdrop { background: var(--scrim); }
  .design-chooser h2 { margin: 0; font: 600 clamp(26px, 5vw, 36px)/1.05 var(--font-display); }
  .design-chooser p { margin: 0; color: var(--muted); }
  .design-chooser button { width: 100%; min-height: 48px; }
  .options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  label { position: relative; display: flex; flex-direction: column; gap: 10px; cursor: pointer; }
  input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .name { display: flex; align-items: center; gap: 8px; font-weight: 600; }
  .radio { width: 20px; height: 20px; flex: none; display: grid; place-items: center; border: 2px solid var(--line-strong); border-radius: 50%; }
  .thumbnail { display: flex; aspect-ratio: 3 / 4; overflow: hidden; border: 2px solid transparent; border-radius: var(--r-photo); }
  input:checked ~ .thumbnail { border-color: var(--accent); }
  input:checked ~ .name .radio::after { content: ''; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
  input:focus-visible ~ .thumbnail { outline: 3px solid var(--focus); outline-offset: 2px; }
  .mini { width: 100%; display: flex; flex-direction: column; gap: 7%; padding: 10% 9%; background: #f7f1ee; color: #2a1f22; }
  .title { font: 500 clamp(16px, 5.4vw, 26px)/1 'Cormorant Garamond', serif; }
  .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8%; flex: 1; }
  .card { display: flex; flex-direction: column; gap: 6%; }
  .photo { flex: 1; border-radius: 10px; background-size: cover; background-position: center; }
  .line { height: 4px; width: 70%; background: #cdb8b5; border-radius: 2px; }
  .bar { height: 14%; background: #7a2e3b; border-radius: 8px; }
  .brut { background: #eef0f2; color: #12161c; }
  .brut .title { font: 700 clamp(14px, 4.6vw, 22px)/.95 'Fira Sans Condensed', sans-serif; text-transform: uppercase; }
  .brut .cards { display: flex; flex-direction: column; gap: 0; }
  .brut .card { display: grid; grid-template-columns: 34% 1fr; flex: 1; gap: 0; border: 1.5px solid #12161c; background: white; }
  .brut .card + .card { border-top: 0; }
  .brut .photo { border-right: 1.5px solid #12161c; border-radius: 0; }
  .brut .line { margin: 12% 10%; width: auto; background: #4a5563; border-radius: 0; }
  .brut .bar { background: #1e2f5c; border-radius: 2px; }
  @media (min-width: 720px) {
    .design-chooser { inset: 0; margin: auto; border-radius: var(--r-sheet); }
  }
</style>
