/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MAIN_ROLE_PRECEDENCE } from '@/lib/main-role';
import { GreetingBackground, GreetingMotif } from './GreetingArt';

jest.mock('./volunteer-welcome.module.css', () => ({}));

function mount(element: ReturnType<typeof createElement>) {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(element));
  return { host, unmount: () => act(() => root.unmount()) };
}

test.each(MAIN_ROLE_PRECEDENCE)('every role home has a decorative motif: %s', (role) => {
  const { host, unmount } = mount(createElement(GreetingMotif, { role }));
  const svg = host.querySelector(`svg[data-greeting-motif="${role}"]`);
  expect(svg?.getAttribute('aria-hidden')).toBe('true');
  expect(svg?.childElementCount).toBeGreaterThan(2);
  unmount();
});

test('the shared background stays out of the accessibility tree', () => {
  const { host, unmount } = mount(createElement(GreetingBackground));
  const svgs = host.querySelectorAll('svg');
  expect(svgs).toHaveLength(2);
  svgs.forEach((svg) => expect(svg.getAttribute('aria-hidden')).toBe('true'));
  unmount();
});
