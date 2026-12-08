/** @jest-environment jsdom */
import { captureFields, restoreFields } from './station-draft';

jest.mock('./db', () => ({ db: {} }));

function form() {
  document.body.innerHTML = `
    <div id="root">
      <input id="systolic1" type="number" value="" />
      <input id="note" type="text" value="" />
      <input id="secret" type="hidden" value="x" />
      <input id="smoker" type="checkbox" />
      <textarea id="comments"></textarea>
      <select id="site"><option value="">-</option><option value="LEFT_ARM">Left</option></select>
      <input type="text" value="no id" />
    </div>`;
  return document.getElementById('root')!;
}

describe('station draft fields', () => {
  it('captures typed native fields by id and skips empty, hidden and unnamed ones', () => {
    const root = form();
    (root.querySelector('#systolic1') as HTMLInputElement).value = '152';
    (root.querySelector('#smoker') as HTMLInputElement).checked = true;
    (root.querySelector('#comments') as HTMLTextAreaElement).value = 'Dizzy';
    (root.querySelector('#site') as HTMLSelectElement).value = 'LEFT_ARM';

    expect(captureFields(root)).toEqual({
      systolic1: '152',
      smoker: true,
      comments: 'Dizzy',
      site: 'LEFT_ARM',
    });
  });

  it('restores through input events so controlled inputs see them', () => {
    const root = form();
    const seen: string[] = [];
    root.addEventListener('input', (event) => seen.push((event.target as HTMLElement).id));

    const restored = restoreFields(root, { systolic1: '152', smoker: true, missing: '1' });

    expect(restored).toBe(2);
    expect((root.querySelector('#systolic1') as HTMLInputElement).value).toBe('152');
    expect((root.querySelector('#smoker') as HTMLInputElement).checked).toBe(true);
    expect(seen).toContain('systolic1');
  });
});
