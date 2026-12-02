<script lang="ts">
  import type { Snippet } from 'svelte';
  let { message, children, alert = false }: { message: string; children?: Snippet; alert?: boolean } = $props();
</script>

<div class="notice notice--error" role={alert ? 'alert' : 'status'}>
  <span class="notice__icon">
    <svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.5"/></svg>
  </span>
  <div class="notice__body"><span>{message}</span>{@render children?.()}</div>
</div>
