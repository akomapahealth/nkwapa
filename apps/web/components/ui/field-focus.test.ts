/** @jest-environment jsdom */
import { focusFirstInvalid } from './field';

beforeEach(() => {
  document.body.innerHTML =
    '<input id="systolicBp"><button id="bpSite"></button><input id="weight">';
  window.matchMedia = jest.fn().mockReturnValue({ matches: true }) as never;
  HTMLElement.prototype.scrollIntoView = jest.fn();
});

test('focuses the first listed error and centres it clear of sticky bars', () => {
  focusFirstInvalid({ weight: 'x', systolicBp: 'y' }, ['systolicBp', 'weight']);
  expect(document.activeElement?.id).toBe('systolicBp');
  expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({
    block: 'center',
    behavior: 'auto',
  });
});

test('an error the order does not list still gets focus', () => {
  // The BP site error was missing from the measurement order, so a refused save moved nothing.
  focusFirstInvalid({ bpSite: 'Select the blood pressure site.' }, ['systolicBp', 'weight']);
  expect(document.activeElement?.id).toBe('bpSite');
});
