import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { RoomViews } from '../../storage/shiftCheckpoint';
import { computeViewport } from '../../renderer';
import { MAX_ZOOM, OVERVIEW, cameraViewport, diningViewport, moveCamera } from '../../renderer/camera';
import type { HitTarget, Vec2, ViewportTransform } from '../../types';
import { TOUCH_TARGET_SLOP } from './inputMapping';

type Pointer = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;
type Tap = { clientX: number; clientY: number; hit: HitTarget | null };
type Contact = { pos: Vec2; start: Vec2; hit: HitTarget | null; moved: boolean; following?: Tap };
const STEPS = [1, 1.6, 2.25, 3, 3.5, 4.25, MAX_ZOOM];

function localPoint(pointer: Pick<Pointer, 'clientX' | 'clientY'>, rect: DOMRect): Vec2 {
  return { x: pointer.clientX - rect.left, y: pointer.clientY - rect.top };
}

function pair(a: Vec2, b: Vec2) {
  return {
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

export function useRoomCamera(
  canvas: RefObject<HTMLCanvasElement | null>,
  enabled: boolean,
  dragging: RefObject<unknown>,
  hover: RefObject<HitTarget | null>,
  deepBooths: boolean,
  initial?: RoomViews,
) {
  const view = useRef(initial?.landscape ?? OVERVIEW);
  const [zoom, setZoom] = useState(view.current.zoom);

  // Keep pan updates off React's render path. Only zoom changes affect the controls.
  const controls = useMemo(() => {
    const contacts = new Map<number, Contact>();
    function move(request: number, from?: Vec2, to?: Vec2) {
      const rect = canvas.current?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return;
      const base = diningViewport(computeViewport(rect.width, rect.height, window.devicePixelRatio), deepBooths);
      const center = from ?? { x: rect.width / 2, y: rect.height / 2 };
      const next = moveCamera(base, view.current, request, center, to ?? center);
      if (next.zoom !== view.current.zoom) setZoom(next.zoom);
      view.current = next;
      hover.current = null;
    }
    function focus(x: number, y: number, zoom = 1.9) {
      if (dragging.current) return;
      view.current = { x, y, zoom };
      hover.current = null;
      setZoom(zoom);
    }
    function step(direction: number) {
      if (dragging.current) return;
      const z = view.current.zoom;
      const next = direction > 0
        ? STEPS.find(s => s > z + .005) ?? MAX_ZOOM
        : [...STEPS].reverse().find(s => s < z - .005) ?? 1;
      // Keep the first ticket visible while enlarging the queue. Pinch
      // and drag still allow free framing anywhere else in the room.
      if (direction && view.current.x === 0) {
        focus(0, next >= 4 ? 316 : next >= 3.5 ? 368 : 395, next);
      } else move(direction ? next : 1);
    }
    function pan(x: number, y: number) {
      if (view.current.zoom > 1) move(view.current.zoom, { x: 0, y: 0 }, { x, y });
    }
    function down(e: Pointer, hit: HitTarget | null) {
      const el = canvas.current;
      if (!el || contacts.size >= 2) return;
      const pos = localPoint(e, el.getBoundingClientRect());
      const id = e.pointerId;
      const contact: Contact = { pos, start: pos, hit, moved: [...contacts.values()].some(c => c.moved) };
      contacts.set(id, contact);
      try { el.setPointerCapture(e.pointerId); } catch { /* Synthetic pointer */ }
    }
    function drag(e: Pointer & Pick<PointerEvent, 'pointerType'>) {
      const contact = contacts.get(e.pointerId);
      if (!contact || !canvas.current) return false;
      const pos = localPoint(e, canvas.current.getBoundingClientRect());
      const other = [...contacts.values()].find(item => item !== contact);
      if (other) {
        // Two thumbs may overlap briefly when seating or queuing jobs.
        // Only commit to a pinch after either finger actually moves.
        if (!contact.moved && Math.hypot(pos.x - contact.start.x, pos.y - contact.start.y) <= TOUCH_TARGET_SLOP) return true;
        contact.moved = other.moved = true;
        const a = pair(contact.pos, other.pos);
        const b = pair(pos, other.pos);
        move(view.current.zoom * b.distance / a.distance, a.mid, b.mid);
      } else {
        // Allow a thumb to drift slightly while tapping a booth or station.
        const slop = e.pointerType === 'touch' ? TOUCH_TARGET_SLOP : 7;
        if (!contact.moved && Math.hypot(pos.x - contact.start.x, pos.y - contact.start.y) <= slop) return true;
        contact.moved = true;
        pan(pos.x - contact.pos.x, pos.y - contact.pos.y);
      }
      contact.pos = pos;
      return true;
    }
    function finish(e: Pointer): Tap[] | undefined {
      const contact = contacts.get(e.pointerId);
      if (!contact) return;
      const first = contacts.values().next().value;
      contacts.delete(e.pointerId);
      if (contact.moved) return [];
      const tap = { clientX: e.clientX, clientY: e.clientY, hit: contact.hit };
      // A second thumb that lifts first still acts second (guest, then booth).
      if (first && contact !== first) {
        first.following = tap;
        return [];
      }
      return contact.following ? [tap, contact.following] : [tap];
    }
    function release(id: number) { contacts.delete(id); }
    function clear() { contacts.clear(); }
    // A guest may be held near the screen edge to reveal an offscreen table.
    function scrollEdge(client: Vec2, dt: number) {
      if (view.current.zoom <= 1) return;
      const rect = canvas.current?.getBoundingClientRect();
      if (!rect) return;
      function speed(p: number, size: number) {
        if (p < 36) return Math.min(1, (36 - p) / 30);
        if (p > size - 36) return -Math.min(1, (p - size + 36) / 30);
        return 0;
      }
      const x = speed(client.x - rect.left, rect.width);
      const y = speed(client.y - rect.top, rect.height);
      if (x || y) pan(x * 660 * dt, y * 660 * dt);
    }
    return {
      step, move, pan, down, drag, finish, release, clear, scrollEdge, focus,
      hasContact: () => contacts.size > 0,
      snapshot: (): RoomViews => ({ landscape: view.current }),
      project: (base: ViewportTransform) => cameraViewport(diningViewport(base, deepBooths), view.current),
    };
  }, [canvas, dragging, hover, deepBooths]);

  useEffect(() => {
    const el = canvas.current;
    if (!enabled || !el) return;
    const wheel = (event: WheelEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey || dragging.current) return;
      event.preventDefault();
      const dy = event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? 200 : 1);
      controls.move(view.current.zoom * Math.exp(-dy * .0025), localPoint(event, el.getBoundingClientRect()));
    };
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || dragging.current) return;
      if (e.key === '+' || e.key === '=') controls.step(1);
      else if (e.key === '-' || e.key === '_') controls.step(-1);
      else if (e.key === '0') controls.step(0);
      else if (view.current.zoom > 1 && e.key.startsWith('Arrow')) {
        controls.pan(e.key === 'ArrowLeft' ? 65 : e.key === 'ArrowRight' ? -65 : 0,
          e.key === 'ArrowUp' ? 65 : e.key === 'ArrowDown' ? -65 : 0);
      } else return;
      e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    window.addEventListener('blur', controls.clear);
    window.addEventListener('resize', controls.clear);
    return () => {
      controls.clear();
      el.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', controls.clear);
      window.removeEventListener('resize', controls.clear);
    };
  }, [canvas, controls, dragging, enabled]);
  return { zoom, controls };
}
