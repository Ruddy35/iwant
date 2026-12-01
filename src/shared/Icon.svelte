<script lang="ts">
  type IconName = 'plus' | 'close' | 'share' | 'copy' | 'gift' | 'lists' | 'link'
    | 'edit' | 'check' | 'chevron' | 'grid' | 'send' | 'palette';

  let { name, size = 20 }: { name: IconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if name === 'plus'}
    <path d="M12 5v14M5 12h14" />
  {:else if name === 'close'}
    <path d="m6 6 12 12M18 6 6 18" />
  {:else if name === 'share'}
    <path d="M12 15V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
  {:else if name === 'copy'}
    <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  {:else if name === 'gift'}
    <rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v8h14v-8M12 8v12M12 8H8.5A2.5 2.5 0 1 1 11 5.5L12 8Zm0 0h3.5A2.5 2.5 0 1 0 13 5.5L12 8Z" />
  {:else if name === 'lists'}
    <rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6m-6 4h6m-6 4h4" />
  {:else if name === 'link'}
    <path d="M10 13a4 4 0 0 0 6 .5l4-4a4 4 0 0 0-5.7-5.7l-2 2m1.7 5.2a4 4 0 0 0-6-.5l-4 4a4 4 0 0 0 5.7 5.7l2-2" />
  {:else if name === 'edit'}
    <path d="m15 5 4 4M4 20l4.6-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z" />
  {:else if name === 'check'}
    <path d="m5 12 4 4L19 6" />
  {:else if name === 'chevron'}
    <path d="m9 6 6 6-6 6" />
  {:else if name === 'grid'}
    <rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" />
    <rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" />
  {:else if name === 'palette'}
    <path d="M12 3a9 9 0 0 0 0 18h1a1.7 1.7 0 0 0 1.3-2.8 1.6 1.6 0 0 1 1.2-2.7H17a4 4 0 0 0 4-4C21 6.8 17 3 12 3Z" />
    <circle cx="8" cy="10" r=".5" /><circle cx="12" cy="7" r=".5" /><circle cx="16" cy="9" r=".5" />
  {:else if name === 'send'}
    <path d="m3 10 18-7-4.5 18-5-5-3 3v-5L18 6 8.5 12 3 10Z" />
  {/if}
</svg>
