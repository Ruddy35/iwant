<script lang="ts">
  import Icon from '../../shared/Icon.svelte';
  import { isTone, palettes, readTone, saveTone } from './preferences.ts';
  import './appearance.css';

  let tone = $state(readTone());

  function choose(value: string) {
    if (isTone(value)) {
      tone = value;
      saveTone(value);
    }
  }
</script>

<label class="button outline appearance-trigger">
  <Icon name="palette" size={19} />
  <span>Палитра</span>
  <select aria-label="Палитра" value={tone} onchange={event => choose(event.currentTarget.value)}>
    {#each palettes as palette}
      <option value={palette.id}>{palette.label}</option>
    {/each}
  </select>
</label>
