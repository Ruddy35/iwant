<script lang="ts">
  import WishIcon from './WishIcon.svelte';
  import WishPhoto from './WishPhoto.svelte';
  import type { GiftState } from './wish-presentation.ts';

  let { image = '', hero = false, state: giftState = 'free', eager = false, sizes, emptyLabel = 'Без фото' }: {
    image?: string; hero?: boolean; state?: GiftState; eager?: boolean; sizes?: string; emptyLabel?: string;
  } = $props();
  let loaded = $state('');
  const empty = $derived(!image || image !== loaded);
  const flags = { free: '', reserved: 'В брони', taken: 'Занято', mine: 'Твоя бронь' };
</script>

<div class="ph" class:ph--empty={empty} class:ph--hero={hero} class:ph--reserved={hero && giftState === 'reserved'} class:ph--taken={hero && giftState === 'taken'} class:ph--mine={hero && giftState === 'mine'}>
  {#if empty}
    <WishIcon name="photo" size={hero ? 30 : 26} /><span class="ph__label">{image ? 'Фото недоступно' : emptyLabel}</span>
  {/if}
  {#if image}
    <WishPhoto {image} loading={eager ? 'eager' : 'lazy'} priority={eager ? 'high' : 'auto'} {sizes} placeholder={false}
      onLoad={src => loaded = src} />
  {/if}
  {#if flags[giftState]}<span class={'ph__flag ph__flag--' + giftState}>{flags[giftState]}</span>{/if}
</div>

<style>
  .ph :global(img) { position: absolute; inset: 0; }
  .ph :global(img[hidden]) { display: none; }
</style>
