<script lang="ts">
  import { brut } from '../wish-presentation.ts';
  import WishIcon from '../WishIcon.svelte';
  import type { WishlistViewProps } from './types.ts';

  let { list, onOpen, onHistory, disabled = false }: Pick<WishlistViewProps, 'list' | 'onOpen' | 'onHistory'> & { disabled?: boolean } = $props();
</script>

<div class="cells">
  <button type="button" class={$brut ? 'btn' : 'btn btn--accent-outline btn--sm'} onclick={() => onOpen('share')} {disabled}><WishIcon name="share" size={17} />Поделиться</button>
  <button type="button" class={$brut ? 'btn' : 'btn btn--text btn--sm'} onclick={() => onOpen('list', list)} {disabled}>{#if $brut}<WishIcon name="edit" size={16} />{/if}Изменить</button>
  <button type="button" class={$brut ? 'btn' : 'btn btn--text btn--sm'} onclick={onHistory} {disabled}><WishIcon name="history" size={16} />История</button>
</div>
