<script lang="ts">
  import Icon from '../../../shared/Icon.svelte';
  import { openExternal } from '../../../platform/telegram.ts';

  let { url }: { url: string } = $props();
</script>
{#if url}
  <a class="source" href={url} target="_blank" rel="noopener noreferrer"
    onclick={event => openExternal(event, url)}><Icon name="link" size={15} /> Оригинал на Ohmywishes</a>
{/if}
