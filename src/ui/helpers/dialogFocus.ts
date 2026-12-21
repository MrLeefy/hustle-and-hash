// React calls the ref cleanup when a dialog leaves the tree. Keep Tab in
// the uppermost panel, including a shop opened over a briefing or receipt.
export function dialogFocus(dialog: HTMLElement | null) {
  if (!dialog) return;
  const opener = document.activeElement;
  const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:enabled, a[href], input:enabled, [tabindex="0"]',
  )).filter(el => el.tabIndex >= 0 && !el.closest('[inert]') && el.getClientRects().length);
  if (!dialog.contains(opener)) controls()[0]?.focus({ preventScroll: true });

  const cycle = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const panels = document.querySelectorAll('#root [aria-modal="true"]');
    if (panels[panels.length - 1] !== dialog) return;
    const choices = controls();
    const first = choices[0];
    const last = choices.at(-1);
    const active = document.activeElement;
    if (!dialog.contains(active) || (event.shiftKey ? active === first : active === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };
  document.addEventListener('keydown', cycle);
  return () => {
    document.removeEventListener('keydown', cycle);
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  };
}
