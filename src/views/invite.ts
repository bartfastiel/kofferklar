// An invite link: for another device of one's own, or for a person.
import { post } from '../sync.ts';
import { clear, h, toast } from '../ui/dom.ts';

export async function copy(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(what + ' kopiert');
  } catch {
    toast('Kopieren nicht möglich – bitte von Hand markieren');
  }
}

/** creates an invite and shows its link */
export async function invite(body: object, box: HTMLElement): Promise<void> {
  const res = await post('/api/invites', body).catch(() => null);
  if (!res) return void (clear(box), box.append(h('p', { class: 'hint', role: 'alert' }, 'Einladen geht nur mit Verbindung.')));
  const data = await res.json().catch(() => ({}));
  clear(box);
  if (!res.ok) return void box.append(h('p', { class: 'hint', role: 'alert' }, (data.error && data.error.message) || 'Nicht möglich.'));
  box.append(h('input', { type: 'text', readonly: true, value: data.link, class: 'mono', 'aria-label': 'Einladungslink' }), h('button', { type: 'button', class: 'ghost', onclick: () => void copy(data.link, 'Link') }, 'Link kopieren'));
}
