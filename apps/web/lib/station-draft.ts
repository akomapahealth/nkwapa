import { db } from './db';
import { opsCacheKey, readOpsCache, writeOpsCache } from './ops-cache';
import { getTodayInTimeZone } from './ops';

/**
 * Answers typed into a station form and not saved yet, kept on the device (encrypted at rest with
 * the rest of `ops_cache`) so a reload, a crash or a dead battery does not lose them. One per
 * clinic: with station focus a volunteer holds one patient at a time.
 */
export interface StationDraft {
  visitId: string;
  userId: string;
  fields: Record<string, string | boolean>;
  savedAt: string;
}

const KIND = 'station-draft' as const;

function isStationDraft(value: unknown): value is StationDraft {
  const draft = value as Partial<StationDraft> | null;
  return (
    typeof draft?.visitId === 'string' &&
    typeof draft.userId === 'string' &&
    typeof draft.fields === 'object' &&
    draft.fields !== null
  );
}

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const FIELDS = 'input[id], textarea[id], select[id]';
const SKIPPED = new Set(['hidden', 'file', 'password', 'submit', 'button']);

/**
 * What the form under `root` holds now, by element id.
 * shortcut: native fields only; a Radix select (a button in a portal) is not kept. Give the forms
 * a values API if volunteers lose those picks.
 */
export function captureFields(root: ParentNode): Record<string, string | boolean> {
  const fields: Record<string, string | boolean> = {};
  root.querySelectorAll<Field>(FIELDS).forEach((element) => {
    if (element instanceof HTMLInputElement) {
      if (SKIPPED.has(element.type)) return;
      if (element.type === 'checkbox' || element.type === 'radio') {
        fields[element.id] = element.checked;
        return;
      }
    }
    if (element.value !== '') fields[element.id] = element.value;
  });
  return fields;
}

/**
 * Put saved answers back, through the same events typing fires, so React's controlled inputs
 * take them. Returns how many fields changed.
 */
export function restoreFields(root: ParentNode, fields: Record<string, string | boolean>): number {
  let restored = 0;
  root.querySelectorAll<Field>(FIELDS).forEach((element) => {
    const saved = fields[element.id];
    if (saved === undefined) return;
    if (element instanceof HTMLInputElement && typeof saved === 'boolean') {
      if (element.checked !== saved) {
        element.click();
        restored += 1;
      }
      return;
    }
    if (typeof saved !== 'string' || element.value === saved) return;
    const prototype = Object.getPrototypeOf(element) as object;
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, saved);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    restored += 1;
  });
  return restored;
}

export const saveStationDraft = (clinicId: string, draft: Omit<StationDraft, 'savedAt'>) =>
  writeOpsCache(db, {
    clinicId,
    kind: KIND,
    date: getTodayInTimeZone(),
    data: { ...draft, savedAt: new Date().toISOString() },
  });

/** Today's draft for this visit and person, or null. Another visit's or person's is never returned. */
export async function readStationDraft(
  clinicId: string,
  visitId: string,
  userId: string,
): Promise<StationDraft | null> {
  const record = await readOpsCache<StationDraft>(db, {
    clinicId,
    kind: KIND,
    date: getTodayInTimeZone(),
    isValid: isStationDraft,
  });
  const draft = record?.data;
  return draft && draft.visitId === visitId && draft.userId === userId ? draft : null;
}

export const clearStationDraft = (clinicId: string) =>
  db.ops_cache.delete(opsCacheKey(clinicId, KIND)).catch(() => undefined);
