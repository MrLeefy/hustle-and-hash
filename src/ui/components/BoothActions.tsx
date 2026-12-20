import { useEffect, useRef } from 'react';
import { CUSTOMER_ARCHETYPES } from '../../data';
import type { GameState, GameAction, TableState } from '../../types';

interface Props {
  state: GameState;
  table: TableState;
  close: () => void;
  act: (action: GameAction) => void;
  cancel: (id: string) => void;
  focus: () => void;
}

type Choice = { label: string; action: GameAction };

function boothChoices(state: GameState, table: TableState) {
  const guest = state.parties.find(p => p.id === table.occupiedByPartyId);
  const { hands, maxHands, currentTask, queue } = state.waitress;
  const full = hands.length >= maxHands;
  const choices: Choice[] = [];
  const add = (label: string, action: GameAction) => choices.push({ label, action });
  const tap = (label: string, doubleTap = false) =>
    add(label, { type: 'TAP_TABLE', tableId: table.id, doubleTap });
  const queued = queue.findIndex(q => q.targetId === table.id);
  const here = currentTask?.targetId === table.id;
  const party = state.parties.find(p => p.id === state.selectedPartyId);
  const title = guest ? CUSTOMER_ARCHETYPES[guest.archetype].name + ' · ' + guest.size + (guest.size === 1 ? ' guest' : ' guests')
    : table.capacity + ' seats';
  let status = 'Open booth';
  if (here || queued >= 0) {
    status = here ? 'Pip is on her way.' : 'In line for service';
  } else if (table.wreckedTimer > 0 && !guest) {
    status = 'Under repair';
  } else if (party) {
    if (guest || table.cleanState !== 'clean') status = 'Choose an open booth.';
    else if (table.capacity < party.size) status = 'This group needs ' + party.size + ' seats.';
    else if (party.blueHearts) status = 'Offer a menu first.';
    else add('Seat group', {type: 'SEAT_PARTY', partyId: party.id, tableId: table.id});
  } else if (table.cleanState === 'dirty') {
    status = 'Used dishes';
    if (!full) tap('Clear plates');
    else status = 'Hands full. Empty the tray first.';
  } else if (guest) {
    const snack = guest.snackRequested && !guest.snackServed;
    const pass = state.kitchen.passSlots.find(slot => slot.tableId === table.id && slot.dishId);
    const coffeeOnly = CUSTOMER_ARCHETYPES[guest.archetype].coffeeOnly;
    const coffee = hands.some(h => h.kind === 'COFFEE_CUP');
    if (guest.state === 'WALKING_TO_TABLE') status = 'Coming to the booth';
    else if (guest.state === 'READY_FOR_CHECK') {
      status = 'Ready to pay';
      tap('Collect check');
      if (!full) tap('Collect + clear', true);
    } else if (hands.some(h => h.kind === 'COOKED_DISH' && h.tableId === table.id)) {
      status = 'Plate on your tray';
      tap('Serve meal');
    } else if (snack && hands.some(h => h.kind === 'SNACK_PLATE')) {
      status = 'Snack on your tray';
      tap('Serve snack');
    } else if (guest.state === 'READY_TO_ORDER') {
      status = 'Ready to order';
      if (coffeeOnly && coffee) tap('Serve coffee');
      else if (full) status = 'Hands full. Empty the tray first.';
      else if (coffeeOnly) add('Get coffee', {type: 'TAP_COFFEE_STATION'});
      else tap('Take order');
    } else {
      status = guest.state === 'READING_MENU' ? 'Reading the menu'
        : guest.state === 'EATING' ? 'Enjoying the meal' : 'Bram is cooking';
      if (hands.some(h => h.kind === 'ORDER_TICKET' && h.tableId === table.id)) {
        status = 'Order on your tray';
        add('Post order', {type: 'TAP_ORDER_WHEEL'});
      } else if (pass) {
        status = full ? 'Plate ready. Free a hand first.' : 'Plate ready';
        if (!full) add('Get plate', {type: 'TAP_PASS_SLOT', slotIndex: pass.slotIndex});
      }
      if (coffee && !coffeeOnly) tap('Offer coffee');
    }
  }
  return { title, status, queued, choices };
}

/** A held booth offers explicit choices. Service still uses the normal action
 * queue and its live inventory checks. A normal tap never opens this panel. */
export function BoothActions({ state, table, act, cancel, close, focus }: Props) {
  const { title, status, queued, choices } = boothChoices(state, table);
  const current = state.waitress.currentTask;
  const pending = state.waitress.queue[queued];
  const next = (current && current.actionType !== 'WALK_TO') || state.waitress.taskTimer > 0
    ? state.waitress.queue.filter(q => q.actionType !== 'WALK_TO').length + 1 : 0;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={dialog} className="booth-menu" aria-labelledby="booth-title"
      data-testid="booth-menu" onCancel={close}
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div>
        <header>
          <h2 id="booth-title">Booth #{table.tableNumber}</h2>
          <button type="button" aria-label="Close booth options" onClick={close}>×</button>
        </header>
        <p>{title}</p>
        <strong>{status}</strong>
        <section>
          {choices.map(({ label, action }) => (
            <button type="button" className="btn-enamel btn-green" key={label} onClick={() => act(action)}>
              {next > 0 && action.type !== 'SEAT_PARTY' && <b>#{next} </b>}{label}
            </button>
          ))}
          {pending && <button type="button" className="btn-enamel btn-cherry"
            onClick={() => cancel(pending.id)}>Cancel task #{queued + 1}</button>}
          <button type="button" className="btn-enamel btn-gold" onClick={() =>
            act({type: 'TAP_FLOOR', pos: table.servicePos})}>Walk here</button>
          <button type="button" className="btn-enamel btn-chrome" onClick={focus}>Zoom in</button>
        </section>
      </div>
    </dialog>
  );
}
