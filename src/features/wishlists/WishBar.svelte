<script lang="ts">
  import { brut } from './wish-presentation.ts';
  import WishIcon from './WishIcon.svelte';

  let { label, onClick, plus = false, secondary = false, disabled = false, busy = false, status = '', error = '' }: {
    label: string; onClick?: () => void; plus?: boolean; secondary?: boolean; disabled?: boolean; busy?: boolean; status?: string; error?: string;
  } = $props();
</script>

<div class="bar">
  {#if error}<p class="inline-msg" role="alert"><WishIcon name="info" size={16} /><span>{error}</span></p>{/if}
  {#if status}<p class="bar__status">{status}</p>{/if}
  <button class="btn btn--block btn--lg" class:btn--primary={!secondary} class:btn--secondary={secondary}
    type="button" onclick={onClick} disabled={disabled || busy} aria-busy={busy}>
    {#if plus && !$brut}<WishIcon name="plus" />{/if}
    <span>{label}</span>
    {#if plus && $brut}<WishIcon name="plus" />{/if}
  </button>
</div>
