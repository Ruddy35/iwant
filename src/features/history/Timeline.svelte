<script lang="ts">
  import Icon from '../../shared/Icon.svelte';
  import type { ComponentProps } from 'svelte';
  import { formatDate, formatTimestamp } from '../../shared/format.ts';

  import type { ActivityActor, ActivityEvent, ActivityType } from '../../shared/types.ts';

  interface Props {
    events: ActivityEvent[];
    loading: boolean;
    error: string;
    nextCursor: number | null;
    actor: string;
    actors?: ActivityActor[];
    onActor: (actor: string) => void;
    onLoadMore: () => void;
    onRetry?: () => void;
    onBack: () => void;
    listTitle: string;
  }

  let {
    events, loading, error, nextCursor, actor, actors = [], onActor,
    onLoadMore, onRetry = onLoadMore, onBack, listTitle,
  }: Props = $props();

  const labels: Record<ActivityType, string> = {
    list_view: 'Открытие списка',
    wish_view: 'Просмотр подарка',
    outbound: 'Переход по ссылке',
    reserve: 'Бронирование',
    cancel: 'Отмена брони',
  };
  const icons: Record<ActivityType, ComponentProps<typeof Icon>['name']> = {
    list_view: 'lists', wish_view: 'gift', outbound: 'link', reserve: 'check', cancel: 'close',
  };
</script>

<section class="timeline" aria-labelledby="timeline-title">
  <button class="text-button timeline-back" onclick={onBack}>К вишлисту</button>
  <header class="timeline-heading">
    <div>
      <h1 id="timeline-title">История действий</h1>
      <p>{listTitle}</p>
    </div>
    {#if actors.length}
      <label class="timeline-filter">Посетитель
        <select value={actor} onchange={(event) => onActor(event.currentTarget.value)}>
          <option value="">Все посетители</option>
          {#each actors as person (person.actorId)}
            <option value={person.actorId}>{person.actor}</option>
          {/each}
        </select>
      </label>
    {/if}
  </header>

  <ol class="timeline-events" aria-label="События" aria-busy={loading}>
    {#each events as event (event.id)}
      <li class="timeline-event">
        <span class="timeline-icon"><Icon name={icons[event.type]} size={18} /></span>
        <div class="timeline-event-copy">
          <strong>{labels[event.type]}</strong>
          <span>{event.actor}{#if event.wishTitle} · {event.wishTitle}{/if}</span>
          {#if event.date}<span>Дата подарка · <time datetime={event.date}>{formatDate(event.date)}</time></span>{/if}
        </div>
        <time class="timeline-time" datetime={new Date(event.at).toISOString()}>{formatTimestamp(event.at)}</time>
      </li>
    {/each}
  </ol>
  {#if error}
    <div class="empty compact">
      <p role="alert">{error}</p>
      <button class="button outline" onclick={onRetry}>Попробовать снова</button>
    </div>
  {:else if loading && !events.length}
    <div class="loading" role="status"><span></span> Загружаем историю</div>
  {:else if !events.length}
    <div class="empty compact"><Icon name="lists" size={27} /><h2>Пока нет событий</h2></div>
  {:else if nextCursor}
    <button class="button outline timeline-more" onclick={onLoadMore} disabled={loading}>{loading ? 'Загружаем…' : 'Показать ещё'}</button>
  {/if}
</section>

<style>
  .timeline { max-width: 50rem; margin-inline: auto; }
  .timeline-back { margin-bottom: 1rem; }
  .timeline-heading { display: flex; align-items: end; justify-content: space-between; flex-wrap: wrap; gap: 1rem 1.5rem; margin-bottom: 1.25rem; }
  .timeline-heading h1 { margin: 0; font-size: clamp(1.85rem, 5vw, 2.7rem); letter-spacing: -.045em; line-height: 1.05; }
  .timeline-heading p { color: var(--muted, inherit); margin: .5rem 0 0; overflow-wrap: anywhere; }
  .timeline-filter { display: grid; gap: .35rem; min-width: 12rem; max-width: 100%; font-size: .875rem; }
  .timeline-filter select { width: 100%; appearance: none; font: inherit; color: inherit; padding: .65rem 2rem .65rem .75rem; border: 1px solid var(--line, currentColor); border-radius: .6rem; background: linear-gradient(45deg, transparent 50%, currentColor 50%) calc(100% - 15px) 53% / 5px 5px no-repeat, linear-gradient(135deg, currentColor 50%, transparent 50%) calc(100% - 10px) 53% / 5px 5px no-repeat; }
  .timeline-events { list-style: none; margin: 0; padding: 0; }
  .timeline-event { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: start; gap: .8rem; padding: .9rem 0; border-bottom: 1px solid var(--line, currentColor); }
  .timeline-icon { display: grid; place-items: center; width: 2.25rem; aspect-ratio: 1; border-radius: .65rem; background: var(--panel, color-mix(in srgb, currentColor 8%, transparent)); }
  .timeline-event-copy { display: grid; gap: .25rem; overflow-wrap: anywhere; }
  .timeline-event-copy span, .timeline-time { font-size: .875rem; color: var(--muted, inherit); }
  .timeline-time { white-space: nowrap; }
  .timeline-more { margin-top: 1.25rem; }
  @media (max-width: 480px) {
    .timeline-event { grid-template-columns: auto minmax(0, 1fr); gap: .25rem .7rem; }
    .timeline-time { grid-column: 2; white-space: normal; }
  }
</style>
