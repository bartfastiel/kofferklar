// Redrawing a page in the background (a change made elsewhere) without losing the reader's place: the focus, the
// sections that were opened and what is searched for come back on the new elements.

/** names an element by what it is and says, so the new version of it can be found again */
function nameOf(el: Element): string {
  const line = el.closest<HTMLElement>('[data-id]');
  const text = el.getAttribute('aria-label') || el.getAttribute('href') || el.textContent || '';
  // counts change („Diesmal nicht nötig (2)“)
  return [line ? line.dataset.id : '', el.tagName, text.replace(/\d+/g, '')].join('|');
}

export function keepPlace(root: HTMLElement, draw: () => void): void {
  const at = document.activeElement;
  const focus = at && at !== root && root.contains(at) ? nameOf(at) : '';
  const open = Array.from(root.querySelectorAll('details[open] > summary'), nameOf);
  const search = root.querySelector<HTMLInputElement>('input[type=search]')?.value;
  draw();
  const field = root.querySelector<HTMLInputElement>('input[type=search]');
  if (search && field) {
    field.value = search;
    field.dispatchEvent(new Event('input'));
  }
  root.querySelectorAll('details > summary').forEach((s) => {
    if (open.indexOf(nameOf(s)) >= 0) (s.parentElement as HTMLDetailsElement).open = true;
  });
  if (!focus || (document.activeElement && root.contains(document.activeElement))) return;
  const same = Array.from(root.querySelectorAll<HTMLElement>('a, button, input, summary')).find((el) => nameOf(el) === focus);
  if (same) same.focus({ preventScroll: true });
}
