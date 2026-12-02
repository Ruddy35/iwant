<script lang="ts">
  import { formatDate, formatTime, localDate } from '../../shared/format.ts';
  import type { ActivityActor, ActivityEvent, ActivityType } from '../../shared/types.ts';

  interface Props {
    events: ActivityEvent[];
    loading: boolean;
    error: string;
    nextCursor: number | null;
    actor: string;
    actors: ActivityActor[];
    onActor: (actor: string) => void;
    onLoadMore: () => void;
    onRetry: () => void;
    onShare: () => void;
    listTitle: string;
  }

  let { events, loading, error, nextCursor, actor, actors, onActor, onLoadMore, onRetry, onShare, listTitle }: Props = $props();

  const labels: Record<ActivityType, string> = {
    list_view: 'открыл(а) список',
    wish_view: 'посмотрел(а)',
    outbound: 'перешёл(ла) в магазин:',
    reserve: 'забронировал(а)',
    cancel: 'снял(а) бронь:',
  };

  const days = $derived.by(() => {
    const groups = new Map<string, ActivityEvent[]>();
    for (const event of events) {
      const day = localDate(new Date(event.at));
      const group = groups.get(day);
      if (group) group.push(event);
      else groups.set(day, [event]);
    }
    return groups;
  });
</script>

<div class="screen__body">
  <header class="head">
    <p class="eyebrow">История</p>
    <h1 class="title title--md" tabindex="-1">{listTitle}</h1>
    <p class="note">Кто открывал список и что выбирал. Эту страницу видишь только ты.</p>
  </header>
  <section class="stack" style:gap="16px" aria-label="История действий" aria-busy={loading}>
    {#if actors.length}
      <div class="chips" role="group" aria-label="Посетитель">
        <button class="chip" type="button" aria-pressed={!actor} onclick={() => onActor('')}>Все</button>
        {#each actors as person (person.actorId)}
          <button class="chip" type="button" aria-pressed={actor === person.actorId} onclick={() => onActor(person.actorId)}>{person.actor}</button>
        {/each}
      </div>
    {/if}
    {#if events.length}
      <div>
        {#each days as [day, group] (day)}
          <h2 class="day"><time datetime={day}>{formatDate(day)}</time></h2>
          <ul class="events" aria-label="События">
            {#each group as event (event.id)}
              <li class="event">
                <span class="avatar" aria-hidden="true">{Array.from(event.actor)[0] || '?'}</span>
                <div>
                  <div class="event__text"><b>{event.actor}</b> {labels[event.type]}{event.wishTitle ? ' «' + event.wishTitle + '»' : ''}</div>
                  <div class="event__sub">
                    <time datetime={new Date(event.at).toISOString()}>{formatTime(event.at)}</time>
                    {#if event.date} · подарит <time datetime={event.date}>{formatDate(event.date)}</time>{:else if event.type === 'reserve'} · без даты{/if}
                  </div>
                </div>
              </li>
            {/each}
          </ul>
        {/each}
      </div>
    {/if}
    {#if error}
      <div class="notice notice--error" role="alert">
        <span class="notice__icon" aria-hidden="true">!</span>
        <div class="notice__body"><span>{error}</span><button type="button" class="btn btn--secondary btn--sm" onclick={onRetry}>Попробовать снова</button></div>
      </div>
    {:else if loading && !events.length}
      <span class="sr-only" role="status">Загружаем историю</span>
      {#each [1, 2, 3, 4, 5] as skeleton (skeleton)}
        <div class="event" aria-hidden="true"><div class="skel" style="width:40px;height:40px"></div><div class="stack" style="gap:8px"><div class="skel" style="height:14px;width:80%"></div><div class="skel" style="height:10px;width:40%"></div></div></div>
      {/each}
    {:else if !events.length}
      <div class="empty">
        <h2 class="title title--md">Пока тихо</h2>
        <p>Когда друзья откроют список по ссылке, здесь появятся просмотры и брони.</p>
        <button type="button" class="btn btn--accent-outline" onclick={onShare}>Поделиться списком</button>
      </div>
    {:else if nextCursor}
      <button type="button" class="btn btn--secondary btn--block" onclick={onLoadMore} disabled={loading} aria-busy={loading}>{loading ? 'Загружаем…' : 'Показать ещё'}</button>
    {:else}
      <p class="meta" style="text-align:center;margin:8px 0 0">Это все события</p>
    {/if}
  </section>
</div>
