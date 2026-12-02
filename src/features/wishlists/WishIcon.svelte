<script lang="ts">
  type Name = 'eye' | 'share' | 'forward' | 'edit' | 'history' | 'order' | 'up' | 'down' | 'drag' | 'more' | 'photo' | 'plus' | 'info';
  let { name, size = 18 }: { name: Name; size?: number } = $props();
</script>

<svg class="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
  {#if name === 'eye'}
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" />
  {:else if name === 'share'}
    <path d="M12 15V3M7 8l5-5 5 5M5 13v7h14v-7" />
  {:else if name === 'forward'}
    <path d="M14 5l7 7-7 7M21 12H10a7 7 0 0 0-7 7" />
  {:else if name === 'edit'}
    <path d="M4 20h4L19 9l-4-4L4 16z" />
  {:else if name === 'history'}
    <circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" />
  {:else if name === 'order'}
    <path d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4" />
  {:else if name === 'up'}
    <path d="M6 15l6-6 6 6" stroke-width="1.9" />
  {:else if name === 'down'}
    <path d="M6 9l6 6 6-6" stroke-width="1.9" />
  {:else if name === 'drag'}
    <g fill="currentColor" stroke="none">
      <circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" />
      <circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" />
      <circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" />
    </g>
  {:else if name === 'more'}
    <g stroke-width="2.4"><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></g>
  {:else if name === 'photo'}
    <g stroke-width="1.6"><rect x="3" y="4.5" width="18" height="15" rx="1.5" /><circle cx="9" cy="10" r="1.6" /><path d="M4 18l5-5 4 4 3-3 4 4" /></g>
  {:else if name === 'info'}
    <circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.5" />
  {:else}
    <path d="M12 5v14M5 12h14" stroke-width="1.8" />
  {/if}
</svg>
