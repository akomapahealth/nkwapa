import { BP_SITES } from './clinical-measurements';

const LAST_BP_SITE_KEY = 'nkwapa-last-bp-site';

/** The site of the last BP saved on this device, if it is still a known option. */
export function readLastBpSite(): string | null {
  try {
    const site = window.localStorage.getItem(LAST_BP_SITE_KEY);
    // "Other" needs its own description each time, so it is never offered.
    return site && site !== 'OTHER' && (BP_SITES as readonly string[]).includes(site) ? site : null;
  } catch {
    return null;
  }
}

export function writeLastBpSite(site: string) {
  try {
    window.localStorage.setItem(LAST_BP_SITE_KEY, site);
  } catch {
    // Storage full or blocked: the next reading simply asks again.
  }
}
