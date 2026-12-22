import { CUSTOMER_ARCHETYPES } from '../../data';
import { evaluateSeatingPreview } from '../../engine';
import { plannedStops } from '../../renderer/taskFeedback';
import type { GameState, HitTarget, TableState } from '../../types';

function boothLabel(state: GameState, table: TableState) {
  if (table.wreckedTimer > 0) return 'Repair';
  if (table.cleanState === 'dirty') return 'Bus';
  const party = state.parties.find(p => p.id === table.occupiedByPartyId);
  if (!party) return table.capacity + ' seats';
  switch (party.state) {
    case 'READY_TO_ORDER': return party.archetype === 'fizz' ? 'Coffee' : 'Order';
    case 'READY_FOR_CHECK': return 'Check';
    case 'WAITING_FOR_FOOD':
      if (state.waitress.hands.some(h => h.kind === 'COOKED_DISH' && h.tableId === table.id)) return 'Serve';
      if (state.kitchen.passSlots.some(h => h.tableId === table.id)) {
        const pending = party.members?.filter(m => m.meal === 'ordered');
        const ready = pending?.filter(m => m.cookUntilSec === undefined);
        return pending && ready && ready.length < pending.length
          ? 'Pass ' + ready.length + '/' + pending.length : 'Pass';
      }
      if (state.waitress.hands.some(h => h.kind === 'ORDER_TICKET' && h.tableId === table.id)) return 'Ticket';
      return 'Cook';
    case 'EATING': return 'Eating';
    case 'READING_MENU': return 'Menu';
    default: return 'Seating';
  }
}

export function waitingParties(state: GameState) {
  return state.waitingQueueIds.map(id => state.parties.find(p => p.id === id))
    .filter(p => p && (p.state === 'WAITING_IN_LINE' || p.state === 'WAITING_BLUE_HEARTS'));
}

interface PortraitRailProps { state: GameState; tap: (hit: HitTarget) => void }

/** Fit mode only. Keep the exact same input rules and double-taps as the canvas. */
export function PortraitLine({state, tap}: PortraitRailProps) {
  const route = plannedStops(state);
  const numberFor = (id: string) => route.findIndex(stop => stop.targetId === id) + 1;
  const line = waitingParties(state);
  return (
    <div className="fit-rail fit-line">
      <strong>{line.length ? 'Waiting parties' : 'Line clear'}</strong>
      <div>{line.map(p => p && (
        <button key={p.id} type="button" aria-pressed={state.selectedPartyId === p.id}
          onClick={() => tap({kind: 'waiting_party', id: p.id, worldPos: p.pos})}>
          <b>{CUSTOMER_ARCHETYPES[p.archetype].name.replace('VIP ', '').split(' ')[0]}</b>
          {numberFor(p.id) ? <span className="fit-stop">{numberFor(p.id)}</span> :
            p.blueHearts ? 'Menu' : p.size + (p.size === 1 ? ' guest' : ' guests')}
        </button>
      ))}</div>
    </div>
  );
}

/** Every booth and its next job, at any zoom. A phone held upright can only
 * show a few booths at a readable size, so the others stay one tap away. */
export function PortraitBooths({state, tap}: PortraitRailProps) {
  const route = plannedStops(state);
  const numberFor = (id: string) => route.findIndex(stop => stop.targetId === id) + 1;
  return (
    <div className="fit-booths" role="group" aria-label={state.selectedPartyId ? 'Choose a booth' : 'Booths'}
      data-choosing={!!state.selectedPartyId}>
      <div>{state.tables.map(t => {
        const bonus = state.selectedPartyId && evaluateSeatingPreview(state, state.selectedPartyId, t.id).colorBonus;
        const label = bonus ? '+' + bonus : boothLabel(state, t);
        const stop = numberFor(t.id);
        return <button key={t.id} type="button" data-match={!!bonus} data-ready={['Bus','Serve','Check','Order','Coffee'].includes(label)}
          aria-label={stop ? 'Table ' + t.tableNumber + ', ' + label + ', stop ' + stop : undefined}
          onClick={() => tap({kind: 'table', id: t.id, worldPos: t.pos})}>
          <b>{bonus && !stop ? '✓ ' : ''}#{t.tableNumber}{!!stop && <span className="fit-stop">{stop}</span>}</b>{label}
        </button>;
      })}</div>
    </div>
  );
}
