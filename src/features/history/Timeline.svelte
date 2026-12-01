<script lang="ts">
  import Icon from '../../shared/Icon.svelte';
  import { formatDate, formatTime, localDate } from '../../shared/format.ts';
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
    onShare?: () => void;
    listTitle: string;
  }

  let {
    events, loading, error, nextCursor, actor, actors = [], onActor,
    onLoadMore, onRetry = onLoadMore, onBack, onShare, listTitle,
  }: Props = $props();

  const labels: Record<ActivityType, string> = {
    list_view: 'Открытие списка',
    wish_view: 'Просмотр подарка',
    outbound: 'Переход по ссылке',
    reserve: 'Бронирование',
    cancel: 'Отмена брони',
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

<section class="timeline" aria-labelledby="timeline-title">
  <button class="text-button timeline-back" onclick={onBack}><Icon name="chevron" size={16} /> К вишлисту</button>
  <header class="timeline-heading">
    <p class="eyebrow">{listTitle}</p>
    <h1 id="timeline-title">История действий</h1>
    <p>Кто открывал список и что выбирал. Эту страницу видишь только ты.</p>
  </header>

  {#if actors.length}
    <div class="timeline-filter" role="group" aria-label="Посетитель">
      <button type="button" aria-pressed={!actor} onclick={() => onActor('')}>Все</button>
      {#each actors as person (person.actorId)}
        <button type="button" aria-pressed={actor === person.actorId} onclick={() => onActor(person.actorId)}>{person.actor}</button>
      {/each}
    </div>
  {/if}
  {#each days as [day, group] (day)}
    <section class="timeline-day">
      <h2><time datetime={day}>{formatDate(day)}</time></h2>
      <ul class="timeline-events" aria-label="События">
        {#each group as event (event.id)}
          <li class="timeline-event">
            <span class="timeline-avatar" aria-hidden="true">{Array.from(event.actor)[0] || '?'}</span>
            <div>
              <p><strong>{event.actor}</strong> · <span>{labels[event.type]}</span>{event.wishTitle ? ' · ' + event.wishTitle : ''}</p>
              <p class="event-meta"><time datetime={new Date(event.at).toISOString()}>{formatTime(event.at)}</time>{#if event.date}{' · Дата подарка · '}<time datetime={event.date}>{formatDate(event.date)}</time>{:else if event.type === 'reserve'}{' · Без даты'}{/if}</p>
            </div>
          </li>
        {/each}
      </ul>
    </section>
  {/each}
  {#if error}
    <div class="timeline-error">
      <p role="alert">{error}</p>
      <button class="button outline" onclick={onRetry}>Попробовать снова</button>
    </div>
  {:else if loading && !events.length}
    <div class="timeline-loading" aria-busy="true">
      <p role="status">Загружаем историю</p>
      {#each [0, 1, 2] as row (row)}<div class="loading-row" aria-hidden="true"><span></span><i></i></div>{/each}
    </div>
  {:else if !events.length}
    <div class="timeline-empty">
      <h2>Пока нет событий</h2>
      <p>Когда друзья откроют список по ссылке, здесь появятся просмотры и брони.</p>
      {#if onShare}<button class="button outline" onclick={onShare}><Icon name="share" size={17} /> Поделиться списком</button>{/if}
    </div>
  {:else if nextCursor}
    <button class="button outline timeline-more" onclick={onLoadMore} disabled={loading}>{loading ? 'Загружаем…' : 'Показать ещё'}</button>
  {:else}
    <p class="timeline-end">Это все события</p>
  {/if}
</section>

<style>
  .timeline { max-width: 42rem; margin-inline: auto; min-width: 0; padding-bottom: 24px; }
  .timeline-back { display: inline-flex; align-items: center; gap: 5px; min-height: 44px; margin-bottom: 12px; color: var(--muted); }
  .timeline-back :global(svg) { transform: rotate(180deg); }
  .timeline-heading { display: grid; gap: 10px; margin-bottom: 24px; }
  .timeline-heading h1 { margin: 0; font: 500 32px/1.08 var(--display); }
  .timeline-heading p, .timeline-empty p { max-width: 46ch; margin: 0; color: var(--muted); overflow-wrap: anywhere; }
  .eyebrow { text-transform: uppercase; font-size: 11px; letter-spacing: .14em; }
  .timeline-filter { display: flex; flex-wrap: wrap; gap: 6px; }
  .timeline-filter button { max-width: 100%; min-height: 44px; padding: 0 12px; overflow-wrap: anywhere; border: 1px solid var(--line-strong, var(--line)); border-radius: var(--r-chip, 10px); background: var(--surface); color: var(--muted); font-size: 13px; }
  .timeline-filter button[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); font-weight: 700; background: var(--accent-soft, var(--surface)); }
  .timeline-day h2 { margin: 24px 0 4px; color: var(--muted); font-size: 13px; font-weight: 600; }
  .timeline-events { list-style: none; margin: 0; padding: 0; }
  .timeline-event, .loading-row { display: grid; grid-template-columns: 40px minmax(0, 1fr); align-items: start; gap: 12px; padding: 14px 0; border-bottom: var(--bw, 1px) solid var(--line); }
  .timeline-avatar { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; color: var(--accent); background: var(--accent-soft, var(--surface)); font: 600 22px var(--display); }
  .timeline-event p { margin: 0; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
  .timeline-event .event-meta, .timeline-end { margin-top: 4px; font-size: 12px; color: var(--muted); }
  .timeline-end { margin: 20px 0 0; text-align: center; }
  .timeline-more { margin-top: 20px; width: 100%; }
  .timeline-empty, .timeline-error { display: grid; justify-items: start; gap: 12px; padding: 20px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-btn); }
  .timeline-empty h2 { font: 500 28px/1.1 var(--display); }
  .timeline-error { margin-top: 12px; border-color: var(--danger); }
  .timeline-loading p { font-size: 13px; color: var(--muted); }
  .loading-row span, .loading-row i { background: var(--surface-2, var(--line)); border-radius: var(--r-field, 10px); }
  .loading-row span { height: 40px; }
  .loading-row i { width: 75%; height: 12px; margin-top: 12px; }
  :global(:root[data-design='brut']) :is(.timeline-heading h1, .timeline-empty h2) { text-transform: uppercase; font-weight: 700; }
  :global(:root[data-design='brut']) :is(.timeline-day h2, .timeline-filter button, .eyebrow) { font-family: var(--mono); text-transform: uppercase; }
  :global(:root[data-design='brut']) .timeline-filter { gap: 0; }
  :global(:root[data-design='brut']) .timeline-filter button { flex: 1 0 auto; margin: 0 -1px -1px 0; border-color: var(--line); }
  :global(:root[data-design='brut']) .timeline-filter button[aria-pressed='true'] { background: var(--text); color: var(--bg); }
  :global(:root[data-design='brut']) .timeline-events { border-top: var(--bw, 1.5px) solid var(--line); }
  :global(:root[data-design='brut']) .timeline-avatar { border: var(--bw, 1.5px) solid var(--line); border-radius: 0; color: var(--text); background: var(--surface); font: 500 15px var(--mono); }
  :global(:root[data-design='brut']) .event-meta { font-family: var(--mono); }
</style>
