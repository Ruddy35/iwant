<script lang="ts">
  import { giftDate, type GiftState } from './wish-presentation.ts';

  let { state, date }: { state: GiftState; date?: string } = $props();
</script>

<span class={'status status--' + state}><i class="mark" aria-hidden="true"></i><span>{#if state === 'free'}Свободен{:else if state === 'taken'}Уже выбрали{:else}{state === 'mine' ? 'Твоя бронь' : 'В брони'}{#if date} · <time datetime={date}>{giftDate(date)}</time>{:else if state === 'reserved'} · без даты{/if}{/if}</span></span>
