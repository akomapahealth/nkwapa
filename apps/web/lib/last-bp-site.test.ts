/** @jest-environment jsdom */
import { readLastBpSite } from './last-bp-site';

beforeEach(() => localStorage.clear());

test('offers the last saved site', () => {
  localStorage.setItem('nkwapa-last-bp-site', 'RIGHT_ARM');
  expect(readLastBpSite()).toBe('RIGHT_ARM');
});

test('never offers Other, which needs its own description, or an unknown value', () => {
  localStorage.setItem('nkwapa-last-bp-site', 'OTHER');
  expect(readLastBpSite()).toBeNull();
  localStorage.setItem('nkwapa-last-bp-site', 'LEFT_EAR');
  expect(readLastBpSite()).toBeNull();
});

test('nothing saved yet', () => {
  expect(readLastBpSite()).toBeNull();
});
