/**
 * Names, copy and colors shared by the root metadata, the web manifest and the theme-color meta
 * (#206). Kept free of 'use client' so server modules can import it.
 */
export const APP_NAME = 'Nkwapa EMR';
export const APP_SHORT_NAME = 'Nkwapa';
export const APP_DESCRIPTION =
  'Nkwapa EMR supports multi-clinic hypertension and diabetes workflows, clinical review, prescribing, reminders, and patient follow-up.';

/**
 * Hex forms of the app/globals.css tokens. Browsers paint the splash screen and title bar before
 * any CSS loads, so these must be literal colors. app/manifest.test.ts converts the tokens and
 * fails if a theme change leaves these behind.
 */
export const APP_COLORS = {
  /** :root --background: 184 28% 93% */
  lightBackground: '#E8F1F2',
  /** :root --card: 0 0% 100% */
  lightCard: '#FFFFFF',
  /** :root --primary: 188 100% 27% */
  lightPrimary: '#00778A',
  /** .dark --background: 192 29.4% 6.7% */
  darkBackground: '#0C1416',
  /** .dark --card: 195 22% 11.2% */
  darkCard: '#162023',
} as const;

/** The title and status bar blend into the sticky header, which uses --card. */
export function themeColorFor(theme: 'light' | 'dark'): string {
  return theme === 'dark' ? APP_COLORS.darkCard : APP_COLORS.lightCard;
}
