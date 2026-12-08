/** @jest-environment jsdom */
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PhoneInput } from './PhoneInput';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sent = jest.fn();
function Field() {
  const [value, setValue] = useState('');
  return createElement(PhoneInput, {
    id: 'alt',
    value,
    onChange: (next: string) => {
      sent(next);
      setValue(next);
    },
  });
}

describe('PhoneInput', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    act(() => {
      root = createRoot(host);
      root.render(createElement(Field));
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('keeps the typed number on screen, sends E.164, and leaves naming to its label', () => {
    const input = host.querySelector('input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setter.call(input, '0201234567');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(sent).toHaveBeenLastCalledWith('+233201234567');
    expect(input.value).toBe('0201234567');
    expect(input.hasAttribute('aria-label')).toBe(false);
  });
});
