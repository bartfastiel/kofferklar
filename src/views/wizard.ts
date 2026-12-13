// The configurator: one question per screen, then the title. New trip (#/neu) or changing a trip's answers
// (#/fragen/<id>) – the list follows the answers, what is packed stays packed. The answers for a new trip are a draft on
// this device until saved (src/ui/draft.ts): reloading or the app being closed loses nothing, it resumes where it was.
import { KINDS, QUESTIONS, tagLabel } from '../data/questions.ts';
import { current, link } from '../nav.ts';
import { tagsOf } from '../plan.ts';
import { changeTrip, createTrip, trip } from '../state.ts';
import { cleanAnswers, draftOf, isEmpty, newDraft, parseDraft, resolveStep, setKind, setNights, setPick, steps, titleOf, type Draft } from '../steps.ts';
import { chips } from '../ui/chips.ts';
import { add, clear, h, toast } from '../ui/dom.ts';
import { clearDraft, loadDraft, saveDraft } from '../ui/draft.ts';

// where the last navigation came from: saving a trip's answers goes Back to its list instead of stacking it twice
let from = '';
window.addEventListener('hashchange', (e) => (from = e.oldURL ? new URL(e.oldURL).hash : ''));

const KEY = 'wizard:new';
const nightsText = (n: number): string => (n === 0 ? 'Ohne Übernachtung' : n === 1 ? '1 Nacht' : n + ' Nächte');

export function wizardView(root: HTMLElement, tripId: string): void {
  const existing = tripId ? trip(tripId) : undefined;
  if (tripId && !existing) return void root.appendChild(h('p', { class: 'empty' }, 'Diese Reise gibt es nicht mehr.'));
  const came = from;
  const saved = existing ? undefined : parseDraft(loadDraft(KEY));
  let d: Draft = existing ? draftOf(existing) : saved && !isEmpty(saved) ? saved : newDraft();
  const at = (x: Draft) => Math.max(0, steps(x.answers).indexOf(resolveStep(x.answers, x.step)));
  let index = at(d);
  let notice = d === saved;
  let busy = false;
  let nextBtn: HTMLButtonElement | undefined;

  const persist = () => {
    if (existing) return;
    d.step = steps(d.answers)[index];
    if (isEmpty(d)) clearDraft(KEY);
    else saveDraft(KEY, d);
  };

  const goTo = (i: number) => {
    index = Math.max(0, Math.min(i, steps(d.answers).length - 1));
    notice = false;
    persist();
    render();
  };
  const next = () => goTo(index + 1);

  // one tap discards the draft; the toast brings it back
  const discard = () => {
    const old = d;
    clearDraft(KEY);
    d = newDraft();
    index = 0;
    notice = false;
    render();
    toast('Neu begonnen', {
      label: 'Rückgängig',
      run: () => {
        d = old;
        index = at(d);
        saveDraft(KEY, d);
        // elsewhere by now: it is there again next time
        if (current().route === 'new') render();
      },
    });
  };

  function nav(canGo: boolean): HTMLElement {
    nextBtn = h('button', { type: 'button', class: 'primary', disabled: !canGo, onclick: next }, 'Weiter');
    return h('div', { class: 'wizard-nav' }, index > 0 ? h('button', { type: 'button', class: 'ghost', onclick: () => goTo(index - 1) }, 'Zurück') : h('span'), nextBtn);
  }

  function render(): void {
    clear(root);
    const all = steps(d.answers);
    const step = all[index];
    root.appendChild(h('progress', { class: 'steps', max: all.length, value: index + 1, 'aria-hidden': 'true' }));
    const box = h('section', { class: 'wizard' });
    root.appendChild(box);
    if (notice) {
      box.appendChild(
        h(
          'p',
          { class: 'notice' },
          'Weiter, wo du aufgehört hast. ',
          h('button', { type: 'button', class: 'link', onclick: discard }, 'Neu beginnen'),
        ),
      );
    }
    // the heading takes the focus on every screen, so screen readers hear the question and where they are
    const heading = (text: string) =>
      h('h2', { tabindex: -1 }, step === 'done' ? null : h('span', { class: 'step-count' }, `Frage ${index + 1} von ${all.length - 1}`), text);
    const q = QUESTIONS.find((x) => x.id === step);
    if (step === 'kind') {
      box.append(
        heading('Was steht an?'),
        chips('Art der Reise', KINDS, d.answers.kind ? [d.answers.kind] : [], false, (sel) => {
          setKind(d, sel[0] || '');
          if (d.answers.kind) return next();
          persist();
          if (nextBtn) nextBtn.disabled = true;
        }),
        nav(!!d.answers.kind),
      );
    } else if (step === 'nights') {
      const value = h('output', { class: 'nights-value', 'aria-live': 'polite' });
      const show = () => (value.textContent = nightsText(d.answers.nights));
      show();
      const set = (n: number) => {
        setNights(d, n);
        show();
        persist();
      };
      box.append(
        heading('Wie viele Nächte?'),
        h(
          'div',
          { class: 'stepper' },
          h('button', { type: 'button', class: 'round', 'aria-label': 'Eine Nacht weniger', onclick: () => set(d.answers.nights - 1) }, '−'),
          value,
          h('button', { type: 'button', class: 'round', 'aria-label': 'Eine Nacht mehr', onclick: () => set(d.answers.nights + 1) }, '+'),
        ),
        h(
          'div',
          { class: 'quick', role: 'group', 'aria-label': 'Schnellwahl' },
          [0, 1, 2, 3, 7, 14].map((n) => h('button', { type: 'button', class: 'chip small', onclick: () => (set(n), next()) }, n === 0 ? 'keine' : String(n))),
        ),
        h(
          'label',
          { class: 'field' },
          'Erster Tag (optional)',
          h('input', {
            type: 'date',
            value: d.start,
            oninput: (e: Event) => {
              d.start = (e.target as HTMLInputElement).value;
              persist();
            },
          }),
        ),
        nav(true),
      );
    } else if (q) {
      const many = q.type === 'many';
      const group = chips(q.title, q.options, d.answers.pick[q.id] || [], many, (sel) => {
        setPick(d, q.id, sel);
        if (!many && sel.length) return next();
        persist();
      });
      if (many) group.setAttribute('aria-describedby', 'wizard-hint');
      add(box, heading(q.title), many ? h('p', { class: 'muted', id: 'wizard-hint' }, 'Alles Zutreffende antippen – oder nichts.') : null, group, nav(true));
    } else {
      const input = h('input', {
        type: 'text',
        value: d.titleTouched ? d.title : titleOf(d),
        maxlength: 80,
        enterkeyhint: 'done',
        oninput: (e: Event) => {
          d.title = (e.target as HTMLInputElement).value;
          d.titleTouched = true;
          persist();
        },
      });
      const chosen = Array.from(tagsOf(cleanAnswers(d.answers))).filter((t) => t !== 'nacht' && t !== 'lang' && t !== 'ausland');
      box.append(
        heading(existing ? 'Angaben übernehmen' : 'Fertig – deine Packliste'),
        // a form, so Enter in the name finishes
        h(
          'form',
          {
            onsubmit: (e: Event) => {
              e.preventDefault();
              void finish();
            },
          },
          h('label', { class: 'field' }, 'Name der Reise', input),
          h('p', { class: 'summary' }, chosen.map((t) => h('span', { class: 'tag' }, tagLabel(t)))),
          h(
            'div',
            { class: 'wizard-nav' },
            h('button', { type: 'button', class: 'ghost', onclick: () => goTo(index - 1) }, 'Zurück'),
            h('button', { type: 'submit', class: 'primary' }, existing ? 'Übernehmen' : 'Packliste zeigen'),
          ),
        ),
      );
    }
    (box.querySelector('h2') as HTMLElement).focus({ preventScroll: true });
  }

  async function finish(): Promise<void> {
    // a second tap while saving must not create the trip twice
    if (busy) return;
    busy = true;
    try {
      // answers for questions that are no longer asked (e.g. accommodation without a night) are dropped
      const answers = cleanAnswers(d.answers);
      const name = titleOf(d);
      if (existing) {
        // only what was changed here: someone else may have renamed the trip or changed its answers in the meantime
        const was = draftOf(existing);
        const same = JSON.stringify(answers) === JSON.stringify(cleanAnswers(was.answers));
        await changeTrip(existing, (x) => {
          const t = { ...x, title: name === existing.title ? x.title : name, answers: same ? x.answers : answers };
          if (d.start !== was.start) {
            if (d.start) t.start = d.start;
            else delete t.start;
          }
          return t;
        });
        // Back from the list must not lead into the configurator again
        if (came.split('?')[0] === link('trip', existing.id)) history.back();
        else location.replace(link('trip', existing.id));
      } else {
        const id = await createTrip(name, answers, d.start || undefined);
        clearDraft(KEY);
        location.replace(link('trip', id));
      }
    } finally {
      busy = false;
    }
  }

  render();
}
