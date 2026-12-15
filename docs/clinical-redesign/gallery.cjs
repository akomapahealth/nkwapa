// Run with node docs/clinical-redesign/gallery.cjs. Uses the existing Next image dependency.
const fs = require('node:fs'),
  path = require('node:path'),
  sharp = require('sharp');
const root = path.join(__dirname, 'screenshots');
const list = (folder) =>
  fs
    .readdirSync(path.join(root, folder), { recursive: true })
    .filter((x) => x.endsWith('.png'))
    .sort();
const names = {
  manager: 'Manager dashboard',
  stations: 'Volunteer station',
  today: 'Today Board',
  blood_pressure: 'Blood pressure',
  measurement: 'BP entry',
  review: 'Clinical review',
  chart: 'Patient chart',
  patients: 'Registry',
  'patients-new': 'Registration',
  'admin-users': 'Staff',
  volunteer: 'Volunteer home',
  doctor: 'Doctor home',
  focus: 'Focused queue',
  exact: 'Queue table',
  actions: 'Patient actions',
};
const label = (f) => {
  const [base, w] = f
    .split('/')
    .pop()
    .match(/^(.*)-(\d+)\.png$/)
    .slice(1);
  return (names[base] || base.charAt(0).toUpperCase() + base.slice(1)) + ' · ' + w + ' px';
};
const img = (src, name) =>
  `<a href="screenshots/${src}"><span>${name}</span><img alt="${name}" loading="lazy" src="screenshots/${src}"></a>`;
async function generate() {
  const after = list('redesigned'),
    before = list('baseline'),
    states = list('states'),
    explore = list('explorations'),
    phase = list('phase-two');
  const base = (f) => f.split('/').pop().replace('.png', '');
  // Home greetings: original build, phase one (illustration removed), phase two (motif per role).
  const homes = phase
    .filter(
      (f) =>
        f.startsWith('greetings/') &&
        /^(volunteer|manager|doctor|director|staff)-\d+$/.test(base(f)),
    )
    .map((f) => {
      const [role, w] = base(f).split('-');
      const original = before.find((b) =>
        b.endsWith('/' + (role === 'manager' ? 'manager' : role) + '-' + w + '.png'),
      );
      return `<section data-group="phase-two"><h2>${role.charAt(0).toUpperCase() + role.slice(1)} home · ${w} px</h2><div>${original ? img('baseline/' + original, 'Original') : ''}${img('phase-two/phase-one/' + role + '-' + w + '.png', 'Phase one')}${img('phase-two/' + f, 'Phase two')}</div></section>`;
    })
    .join('');
  // Every other phase-two capture, grouped by folder. "intercepted" and "simulated" in a name mark
  // states produced by answering the request in the browser rather than by the live API.
  const singles = phase
    .filter((f) => !f.startsWith('phase-one/') && !homes.includes(f))
    .map((f) => {
      const caption = f.split('/')[0].replace('-', ' ') + ' · ' + base(f).replace(/-/g, ' ');
      return `<section data-group="phase-two"><div>${img('phase-two/' + f, caption.charAt(0).toUpperCase() + caption.slice(1))}</div></section>`;
    })
    .join('');
  fs.mkdirSync(path.join(root, 'comparisons'), { recursive: true });
  for (const f of after.filter(
    (f) =>
      /\/(manager|stations|today|measurement|chart|patients-new)-(1440|390)\.png/.test(f) &&
      before.includes(f),
  )) {
    const files = ['baseline', 'redesigned'].map((p) => path.join(root, p, f));
    const { width, height } = await sharp(files[0]).metadata();
    await sharp({ create: { width: 2 * width + 16, height, channels: 3, background: '#bdcece' } })
      .composite(files.map((input, i) => ({ input, left: i * (width + 16), top: 0 })))
      .png()
      .toFile(path.join(root, 'comparisons', path.basename(f)));
  }
  const pair = (f) =>
    `<section data-group="${f.split('/')[0]}"><h2>${label(f)}</h2><div>${before.includes(f) ? img('baseline/' + f, 'Before') : ''}${img('redesigned/' + f, 'Redesign')}</div></section>`;
  const prototypes = explore
    .filter((f) => f.includes('-calm-'))
    .map(
      (f) =>
        `<section data-group="explorations"><h2>${label(f.replace('-calm', ''))}</h2><div>${['calm', 'operations', 'flow'].map((mode, i) => img('explorations/' + f.replace('-calm', '-' + mode), ['Clinical Calm', 'Clinical Operations', 'Care Flow'][i])).join('')}</div></section>`,
    )
    .join('');
  fs.writeFileSync(
    path.join(__dirname, 'index.html'),
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nkwapa · Clinical review</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f3f7f7;color:#17343b;font:16px/1.5 system-ui}header{background:#073b43;color:white;padding:2em 5vw}header b{color:#ffcd1a}p{max-width:76ch}nav{display:flex;gap:.45em;flex-wrap:wrap;padding:1em 5vw;background:white;position:sticky;top:0;border-bottom:1px solid #d3e0e0}button{border:0;border-radius:6px;background:#e5eeee;padding:.7em 1em;color:#123c44;font:inherit;cursor:pointer}button[aria-pressed=true]{background:#006574;color:white}section{padding:1em 5vw 2em}section>div{display:flex;gap:1em}a{flex:1;min-width:0;text-decoration:none;color:#006574;font-weight:600}span{display:block;margin-bottom:.5em}img{display:block;width:100%;border:1px solid #cadada;border-radius:8px}section[data-group=mobile],section[data-group=states]{max-width:950px;margin:auto}section[data-group=states] img,section[data-group=phase-two]>div>a:only-child img{max-width:430px}h1,h2{letter-spacing:-.035em;margin:.4em 0}h2{font-size:1.2em}@media(max-width:700px){section>div{flex-direction:column}nav{position:static}}</style>
<header><b>nkwapa+</b><h1>Clinical workspace review</h1><p>Follow a patient from registration to handover, or open a station alert and compare independent wait times. Select any capture for full resolution.</p><p>Synthetic clinic · Experimental branch · Pending field validation. Waits and shift times vary between captures. Screens include live API results and deliberately interrupted requests.</p><p>Watch for the station shortcut, the separate timer on each patient and the Take button inside the ticket. Open questions include keyboard clearance on physical phones, long queues and usability for new volunteers. <a style="color:white;text-decoration:underline" href="REVIEW.md">Read the review</a></p></header>
<nav aria-label="Screen groups">${['desktop', 'mobile', 'tablet', 'explorations', 'states', 'phase-two', 'walkthroughs'].map((group, i) => `<button aria-pressed="${!i}" value="${group}">${group.charAt(0).toUpperCase() + group.slice(1)}</button>`).join('')}</nav>
<main>${after
      .sort((a, b) =>
        ['manager', 'stations', 'today', 'measurement'].reduce(
          (n, x) => n + Number(b.includes('/' + x + '-')) - Number(a.includes('/' + x + '-')),
          0,
        ),
      )
      .map(pair)
      .join(
        '',
      )}${prototypes}${homes}${singles}${states.map((f) => `<section data-group="states"><div>${img('states/' + f, label(f))}</div></section>`).join('')}<section data-group="walkthroughs"><h2>Manager · alert to focused queue</h2><video controls preload="metadata" style="width:100%" src="walkthroughs/desktop.mp4"></video><h2>Volunteer · take, record, sync and hand over</h2><video controls preload="metadata" style="max-width:100%" src="walkthroughs/mobile.mp4"></video><h2>Phase two · volunteer on a phone: floating Take, refused then confirmed save, handover, chat</h2><video controls preload="metadata" style="max-width:100%" src="walkthroughs/phase-two-mobile.mp4"></video><h2>Phase two · administrator: docked chat, staff search, audit, staff activity, notifications, settings</h2><video controls preload="metadata" style="width:100%" src="walkthroughs/phase-two-desktop.mp4"></video></section></main>
<script>function show(id){document.querySelectorAll('section').forEach(s=>s.hidden=s.dataset.group!==id);document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.value===id))}document.querySelectorAll('button').forEach(b=>b.onclick=()=>{show(b.value);window.scrollTo(0,0)});show('desktop')</script></html>`,
  );
}
generate();
