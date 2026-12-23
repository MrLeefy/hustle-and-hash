declare global { interface Window { dinerBack?: () => boolean } }

/** Closes whatever is on top, the same way Escape does. */
export function pressEscape() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

export const panelOpen = () => !!document.querySelector('#root [aria-modal="true"]');
