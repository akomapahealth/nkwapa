import type { MainRole } from '@/lib/main-role';
import styles from './volunteer-welcome.module.css';

/**
 * The greeting band's artwork: one shared background (contour lines, the patient's path, a wave
 * edge) and a small line motif for each role. Original drawings, decorative only; colours come
 * from theme tokens so light and dark follow automatically.
 */
export function GreetingBackground() {
  return (
    <>
      <svg
        className={styles.contours}
        viewBox="0 150 1200 200"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        {[0, 1, 2, 3].map((line) => (
          <path
            key={line}
            vectorEffect="non-scaling-stroke"
            transform={`translate(0 ${line * 28})`}
            d="M-40 250 C90 300 200 190 340 240 S560 300 690 240 S920 185 1040 238 S1190 290 1240 232"
          />
        ))}
      </svg>
      <svg
        className={styles.wave}
        viewBox="0 0 1200 40"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <path className={styles.back} d="M0 12 Q160 40 350 18 T700 18 T1200 16 V40 H0Z" />
        <path className={styles.front} d="M0 24 Q160 40 350 24 T700 24 T1200 24 V40 H0Z" />
        <path
          className={styles.edge}
          vectorEffect="non-scaling-stroke"
          d="M0 24 Q160 40 350 24 T700 24 T1200 24"
        />
      </svg>
    </>
  );
}

const MOTIFS: Record<MainRole, () => JSX.Element> = {
  // The patient's path: three stations on one line, the volunteer's own marked in gold, and a ticket.
  VOLUNTEER: () => (
    <>
      <path d="M8 80 C30 80 34 52 58 52 S86 24 112 22" />
      <circle cx="12" cy="80" r="5" className={styles.fill} />
      <circle cx="58" cy="52" r="7" className={styles.accent} />
      <circle cx="108" cy="23" r="5" className={styles.fill} />
      <path d="M70 70 h34 a4 4 0 0 1 4 4 v4 a4 4 0 0 0 0 8 v4 a4 4 0 0 1 -4 4 h-34 a4 4 0 0 1 -4 -4 v-4 a4 4 0 0 0 0 -8 v-4 a4 4 0 0 1 4 -4z" />
      <path d="M78 80 h18 M78 86 h12" />
    </>
  ),
  // Station lanes with the long-wait threshold and a clock: the clinic at a glance.
  MANAGER: () => (
    <>
      <path d="M8 30 h52 M8 52 h78 M8 74 h36" />
      <circle cx="60" cy="30" r="4" className={styles.fill} />
      <circle cx="86" cy="52" r="4" className={styles.accentStroke} />
      <circle cx="44" cy="74" r="4" className={styles.fill} />
      <path d="M72 18 v70" strokeDasharray="3 4" className={styles.accentStroke} />
      <circle cx="100" cy="24" r="14" />
      <path d="M100 16 v8 l6 4" />
    </>
  ),
  // A stethoscope resting on a signed note.
  DOCTOR: () => (
    <>
      <path d="M64 14 h40 a6 6 0 0 1 6 6 v58 a6 6 0 0 1 -6 6 h-40 a6 6 0 0 1 -6 -6 v-58 a6 6 0 0 1 6 -6z" />
      <path d="M68 30 h28 M68 40 h22 M68 50 h26" />
      <path d="M70 66 l6 6 l12 -12" className={styles.accentStroke} />
      <path d="M14 12 v18 a14 14 0 0 0 28 0 v-18" />
      <path d="M28 44 v14 a16 16 0 0 0 16 16 h4" />
      <circle cx="54" cy="74" r="7" className={styles.accent} />
    </>
  ),
  // The clinic and its trend: a building beside bars that rise.
  DIRECTOR: () => (
    <>
      <path d="M8 86 h104" />
      <path d="M14 86 v-40 l26 -20 l26 20 v40" />
      <path d="M34 86 v-16 h12 v16" />
      <path d="M40 42 v12 M34 48 h12" className={styles.accentStroke} />
      <path d="M78 86 v-18 M90 86 v-30 M102 86 v-44" />
      <path d="M76 56 l14 -12 l12 -10" className={styles.accentStroke} />
    </>
  ),
  // Configuration: settings sliders beside a shield for access.
  SYSTEM_ADMIN: () => (
    <>
      <path d="M14 16 v70 M38 16 v70 M62 16 v70" />
      <circle cx="14" cy="60" r="6" className={styles.fill} />
      <circle cx="38" cy="32" r="6" className={styles.accent} />
      <circle cx="62" cy="70" r="6" className={styles.fill} />
      <path d="M98 14 l18 8 v20 c0 18 -8 30 -18 36 c-10 -6 -18 -18 -18 -36 v-20z" />
      <path d="M90 46 l6 6 l12 -12" className={styles.accentStroke} />
    </>
  ),
};

export function GreetingMotif({ role }: { role: MainRole }) {
  const Motif = MOTIFS[role];
  return (
    <svg
      className={styles.motif}
      viewBox="0 0 120 96"
      aria-hidden="true"
      focusable="false"
      data-greeting-motif={role}
    >
      <Motif />
    </svg>
  );
}
