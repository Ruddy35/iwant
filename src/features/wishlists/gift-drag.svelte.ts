type Drag = {
  id: string; pointer: number; startX: number; startY: number; scrollTop: number;
  viewport: HTMLElement; grid: HTMLElement; over: string; dx: number; dy: number;
};

export function createGiftDrag(move: (id: string, target: string) => void) {
  let drag = $state.raw<Drag | null>(null);

  function start(id: string, event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    const handle = event.currentTarget as HTMLButtonElement;
    const viewport = handle.closest<HTMLElement>('.viewport');
    const grid = handle.closest<HTMLElement>('.gifts');
    if (!viewport || !grid) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    drag = { id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
      scrollTop: viewport.scrollTop, viewport, grid, over: id, dx: 0, dy: 0 };
  }

  function track(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const { viewport, grid, id } = drag;
    const bounds = viewport.getBoundingClientRect();
    if (event.clientY < bounds.top + 140) viewport.scrollTop -= 12;
    else if (event.clientY > bounds.bottom - 120) viewport.scrollTop += 12;
    let over = id;
    for (const card of grid.querySelectorAll<HTMLElement>('[data-gid]')) {
      if (card.dataset.gid === id) continue;
      const { left, right, top, bottom } = card.getBoundingClientRect();
      if (event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) {
        over = card.dataset.gid!;
        break;
      }
    }
    drag = { ...drag, dx: event.clientX - drag.startX, dy: event.clientY - drag.startY + viewport.scrollTop - drag.scrollTop, over };
  }

  function end(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const { id, over } = drag;
    drag = null;
    if (over !== id) move(id, over);
  }

  function cancel() { drag = null; }

  return { get current() { return drag; }, start, track, end, cancel };
}
