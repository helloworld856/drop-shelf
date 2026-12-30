import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

type Move = { type: 'move'; id: string; target: string; after: boolean };

// The grip owns a pointer gesture. Row drags still go through Electron's native startDrag.
export function useRowReorder(dispatch: (action: Move) => void) {
  const listRef = useRef<HTMLElement>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const [reordering, setReordering] = useState(false);

  const cancelReorder = useCallback(() => {
    if (!cleanup.current) return false;
    cleanup.current();
    return true;
  }, []);

  useEffect(() => () => { cancelReorder(); }, [cancelReorder]);

  const startReorder = useCallback((event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    const list = listRef.current;
    const grip = event.currentTarget;
    const row = grip.closest<HTMLElement>('[data-shelf-id]');
    if (!list || !row || event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    event.preventDefault();
    cancelReorder();
    const pointerId = event.pointerId;
    grip.setPointerCapture(pointerId);
    setReordering(true);
    row.dataset.moving = 'true';
    let marker: HTMLElement | null = null;
    let y = event.clientY;
    let frame = 0;

    const locate = () => {
      const rect = list.getBoundingClientRect();
      const clamped = Math.min(rect.bottom - 10, Math.max(rect.top + 10, y));
      const x = rect.left + rect.width / 2;
      const hit = (at: number) => document.elementFromPoint(x, at)?.closest<HTMLElement>('[data-shelf-id]');
      // Include the gap between rows and the empty space below a short list.
      let target = hit(clamped) ?? hit(clamped - 2);
      const last = list.lastElementChild;
      if (!target && last instanceof HTMLElement && clamped > last.getBoundingClientRect().bottom) {
        target = last;
      }
      if (!target || !list.contains(target)) return;
      if (marker && marker !== target) delete marker.dataset.insert;
      marker = target;
      const bounds = target.getBoundingClientRect();
      target.dataset.insert = clamped < bounds.top + bounds.height / 2 ? 'before' : 'after';
    };
    const scroll = () => {
      frame = 0;
      const rect = list.getBoundingClientRect();
      const speed = y < rect.top + 26 ? -7 : y > rect.bottom - 26 ? 7 : 0;
      if (!speed) return;
      const previous = list.scrollTop;
      list.scrollTop += speed;
      if (previous !== list.scrollTop) {
        locate();
        frame = requestAnimationFrame(scroll);
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      locate();
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      locate();
      const target = marker?.dataset.shelfId;
      if (target && target !== id) {
        dispatch({ type: 'move', id, target, after: marker?.dataset.insert === 'after' });
      }
      cancelReorder();
    };
    cleanup.current = () => {
      cleanup.current = null;
      if (frame) cancelAnimationFrame(frame);
      if (marker) delete marker.dataset.insert;
      delete row.dataset.moving;
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', finish);
      grip.removeEventListener('lostpointercapture', cancelReorder);
      grip.removeEventListener('pointercancel', cancelReorder);
      window.removeEventListener('blur', cancelReorder);
      if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId);
      setReordering(false);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', finish);
    grip.addEventListener('lostpointercapture', cancelReorder);
    grip.addEventListener('pointercancel', cancelReorder);
    window.addEventListener('blur', cancelReorder);
  }, [cancelReorder, dispatch]);

  return { listRef, startReorder, cancelReorder, reordering };
}
