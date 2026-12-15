/**
 * The latest Nkwapa release, for the landing page banner and its "what's new" dialog.
 *
 * Every merge to main publishes a GitHub release (deploy.yml, Tag Release). Its plain-language
 * notes come from a "## For clinic teams" section in the release PR's description, which the job
 * copies into the release body:
 *
 *   ## For clinic teams
 *   ### New
 *   - **Register a patient who has no ID document.** Choose "No ID document" at registration.
 *
 * The landing page refetches every five minutes, so a new release appears without a code change.
 * The web deploy finishes before the release is tagged, so a fresh build still shows the previous
 * version until the next refetch.
 */

export interface ReleaseNote {
  lead: string;
  text: string;
}

export interface ReleaseGroup {
  heading: string;
  items: ReleaseNote[];
}

export interface Release {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  groups: ReleaseGroup[];
}

export const CLINIC_NOTES_HEADING = '## For clinic teams';

const RELEASES_URL = 'https://api.github.com/repos/akomapahealth/nkwapa/releases/latest';

/** Used when GitHub cannot be reached at build or revalidation time. Keep it on the latest release. */
export const FALLBACK_RELEASE: Release = {
  version: '2.3.1',
  date: '2026-12-15',
  groups: [
    {
      heading: 'Improved in 2.3.1',
      items: [
        {
          lead: 'The measurement form starts higher on a phone.',
          text: 'On a station visit the first field is much closer to the top, and the measurement site fills in with the last one used on your phone. Check it and change it if it is wrong.',
        },
        {
          lead: 'Phones show everything without scrolling sideways.',
          text: 'Metrics figures sit in two columns, staff activity is one card per person, and the audit log says what happened in plain words.',
        },
        {
          lead: 'Chat sits beside your work.',
          text: 'On a laptop, chat docks at the side so you can keep working. In the header, chat now comes before your profile picture.',
        },
        {
          lead: 'Clearer saves.',
          text: 'If a measurement cannot be saved, the screen moves to the field that needs fixing. A reading saved offline says when it has synced.',
        },
        {
          lead: 'Easier to read with large text.',
          text: "The header and bottom menu labels stay readable when your phone's text size is turned up.",
        },
        {
          lead: 'My health is calmer for new patients.',
          text: 'Until a reading is logged there is one message and a button, not seven empty boxes.',
        },
      ],
    },
    {
      heading: 'Fixed in 2.3.1',
      items: [
        {
          lead: 'Patients land on their portal.',
          text: 'Signing in no longer shows a patient a staff page saying they have no access.',
        },
        {
          lead: 'A patient you sent on stays gone.',
          text: 'After handing a patient to the next station, they no longer flash back as your next patient.',
        },
        {
          lead: 'Day numbers are no longer cut off',
          text: "in the doctor's Waiting for review list.",
        },
      ],
    },
    {
      heading: 'New in 2.3',
      items: [
        {
          lead: 'Someone who can pass on a message.',
          text: "At registration and when editing a chart, add a second person and their phone for when the patient cannot be reached. The chart shows them under the patient's number, and the follow-up call sheet adds a button to call them.",
        },
        {
          lead: 'Gets care elsewhere.',
          text: 'When a patient now gets care at another clinic, choose Gets care elsewhere to stop their follow-up calls. They are not counted as lost to follow-up, and they come back on the list if they are seen here again.',
        },
        {
          lead: 'Tiers explain themselves.',
          text: "Tap a follow-up tier on the chart, a queue, the worklist or the patient bar to see why: the patient's readings against each line, what happens next and what is still missing.",
        },
        {
          lead: "The last visit's flags at the next visit.",
          text: "A returning patient's station visit shows what their last visit flagged, with the date.",
        },
        {
          lead: 'More screening questions.',
          text: 'Waist size, when blood pressure and blood sugar were last checked, and hours since the last meal for a random sugar test.',
        },
      ],
    },
    {
      heading: 'Improved in 2.3',
      items: [
        {
          lead: 'Danger blood pressure is 180/110.',
          text: 'Refer today now starts at a top number of 180 or a bottom number of 110, everywhere in the app (it was 180/120).',
        },
        {
          lead: 'Flags name their line.',
          text: 'Red flags say which line the reading crossed.',
        },
        {
          lead: 'A tidier station visit header.',
          text: 'The number, status and flags sit on one row, with Ask a doctor and Report a problem below.',
        },
        {
          lead: 'Cleaner pages and buttons.',
          text: 'Each section is a white card on a tinted page, secondary buttons are soft teal, and each page header has one main action.',
        },
        {
          lead: 'Phones.',
          text: 'Station line buttons no longer spill out of their row, and saves use the full width of the bar at the bottom.',
        },
      ],
    },
    {
      heading: 'Fixed in 2.3',
      items: [
        {
          lead: 'Phone numbers stay as typed.',
          text: 'Phone fields no longer add a second +233, and each one is read out by its own label.',
        },
        {
          lead: 'The new sign-in page reaches everyone.',
          text: 'The updated sign-in page now deploys with each release.',
        },
      ],
    },
  ],
};

/** Reads the "## For clinic teams" section of a release body. Anything else is ignored. */
export function parseClinicNotes(body: string): ReleaseGroup[] {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === CLINIC_NOTES_HEADING);
  if (start < 0) return [];

  const groups: ReleaseGroup[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^## /.test(line)) break;
    const heading = line.match(/^### +(.+?)\s*$/);
    if (heading) {
      groups.push({ heading: heading[1], items: [] });
      continue;
    }
    const item = line.match(/^\s*[-*] +\*\*(.+?)\*\*\s*(.*?)\s*$/);
    if (item && groups.length)
      groups[groups.length - 1].items.push({ lead: item[1], text: item[2] });
  }
  return groups.filter((group) => group.items.length > 0);
}

export async function getLatestRelease(): Promise<Release> {
  try {
    const response = await fetch(RELEASES_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        // Optional: lifts the shared 60-requests-an-hour limit build machines can hit.
        ...(process.env.GITHUB_TOKEN
          ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
          : {}),
      },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return FALLBACK_RELEASE;
    const release = (await response.json()) as {
      tag_name?: string;
      published_at?: string;
      body?: string | null;
    };
    const version = release.tag_name?.replace(/^v/, '');
    const date = release.published_at?.slice(0, 10);
    if (!version || !date) return FALLBACK_RELEASE;
    const groups = parseClinicNotes(release.body ?? '');
    return { version, date, groups };
  } catch {
    return FALLBACK_RELEASE;
  }
}
