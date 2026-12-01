<script lang="ts">
  import Showcase from './concepts/Showcase.svelte';
  import type { WishlistViewProps } from './concepts/types.ts';

  let props: WishlistViewProps = $props();
  const visible = $derived(props.filter === 'all' ? props.list.wishes : props.list.wishes.filter(wish =>
    props.filter === 'reserved' ? wish.reserved : !wish.reserved));
  const firstMediaId = $derived(visible.find(wish => wish.image)?.id);
</script>

<Showcase {...props} {visible} {firstMediaId} />
