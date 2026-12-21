// Builds the profile dashboard (light and dark SVG slices) from public GitHub data. No dependencies.
import { mkdirSync, writeFileSync } from 'node:fs';

const USER = 'glzzd';
const OUT = new URL('./', import.meta.url);
const agent = { 'User-Agent': 'profile-dashboard' };
const headers = { ...agent, ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) };

// ───────────── data ─────────────
async function get(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}
async function calendar(query = '') {
  const html = await (await get(`https://github.com/users/${USER}/contributions${query}`, { headers: agent })).text();
  const total = Number(html.match(/<h2[^>]*>\s*([\d,]+)/)[1].replaceAll(',', ''));
  const counts = new Map([...html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>\s*([\d,]+|No)\+? contribution/g)].map((m) => [m[1], m[2] === 'No' ? 0 : Number(m[2].replaceAll(',', ''))]));
  const days = [...html.matchAll(/<td[^>]*data-date="([^"]+)"[^>]*id="([^"]+)"/g)].map((m) => ({ date: m[1], count: counts.get(m[2]) ?? 0 }));
  return { total, days: days.sort((a, b) => a.date.localeCompare(b.date)) };
}

const user = await (await get(`https://api.github.com/users/${USER}`, { headers })).json();
const repos = await (await get(`https://api.github.com/users/${USER}/repos?per_page=100&sort=pushed`, { headers })).json();
const lastYear = await calendar();
const thisYear = new Date().getUTCFullYear();
const firstYear = Number(user.created_at.slice(0, 4));
const years = await Promise.all(
  Array.from({ length: thisYear - firstYear + 1 }, (_, i) => firstYear + i).map(async (y) => ({ y, n: (await calendar(`?from=${y}-01-01&to=${y}-12-31`)).total })),
);
if (lastYear.days.length < 300) throw new Error('Contribution calendar could not be read');
const avatar = Buffer.from(await (await get(`${user.avatar_url}&s=120`)).arrayBuffer()).toString('base64');

const sum = (days) => days.reduce((s, d) => s + d.count, 0);
const today = lastYear.days.at(-1).date;
const weeks = [];
for (let i = lastYear.days.length; i > 0 && weeks.length < 52; i -= 7) weeks.unshift(sum(lastYear.days.slice(Math.max(0, i - 7), i)));
const months = [...lastYear.days.reduce((m, d) => m.set(d.date.slice(0, 7), (m.get(d.date.slice(0, 7)) ?? 0) + d.count), new Map())].slice(-6);
const last30 = lastYear.days.slice(-30);
const langs = [...repos.filter((r) => r.language && !r.fork && r.name !== USER).reduce((m, r) => m.set(r.language, (m.get(r.language) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
const langTotal = langs.reduce((s, [, n]) => s + n, 0);
const latest = repos.filter((r) => r.name !== USER && !r.fork).slice(0, 2);
const stars = repos.reduce((s, r) => s + r.stargazers_count, 0);

// ───────────── drawing ─────────────
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmt = (n) => n.toLocaleString('en-US');
const day = (iso, month = 'short') => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month, year: 'numeric', timeZone: 'Asia/Baku' });
const r1 = (n) => Math.round(n * 10) / 10;
const THEMES = {
  light: { page: '#ffffff', card: '#ffffff', line: '#e6ebf5', tint: '#dbe4f8', tint2: '#f7f9fe', ink: '#14203f', soft: '#5a6785', blue: '#3f6fd8', pale: '#b5c8f2', navy: '#14264f', deep: '#14264f', nav: '#c9d5f0', heart: '#e2384d', pill: '#14264f', pillInk: '#ffffff' },
  dark: { page: '#0f1a33', card: '#152343', line: '#25365f', tint: '#1f3363', tint2: '#152343', ink: '#edf2ff', soft: '#a3b2d6', blue: '#7ba2ff', pale: '#3d5ba3', navy: '#1b3063', deep: '#dbe6ff', nav: '#c9d5f0', heart: '#ff6b7c', pill: '#7ba2ff', pillInk: '#0c1938' },
};
// The sidebar is shown 200px wide from 240 units, so these heights land on whole pixels and leave no seams.
const px = (n) => n * 1.2;
const FONT = "font-family:'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif";
const svg = (w, h, label, body, css = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}"><style>text{${FONT}}.b{font-weight:600}${css}@media(prefers-reduced-motion:reduce){*{animation-play-state:paused!important}}</style>${body}</svg>\n`;
const text = (x, y, size, fill, s, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${esc(s)}</text>`;
const smooth = (p) => p.reduce((d, [x, y], i) => {
  if (!i) return `M${r1(x)} ${r1(y)}`;
  const mid = r1((p[i - 1][0] + x) / 2);
  return `${d}C${mid} ${r1(p[i - 1][1])} ${mid} ${r1(y)} ${r1(x)} ${r1(y)}`;
}, '');
const scale = (values, x, y, w, h) => {
  const max = Math.max(...values, 1);
  return values.map((v, i) => [x + (w * i) / Math.max(values.length - 1, 1), y + h - (h * v) / max]);
};

// 24×24 line icons, drawn for this dashboard.
const ICON = {
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  book: 'M5 4h13v16H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h11M9 8h5',
  star: 'M12 4l2.5 5 5.5.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9 5.5-.8z',
  link: 'M5 10v9M5 5.5v.1M10 19v-9M10 14c0-5 8-6 8 0v5',
  cam: 'M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM12 8.5a3.5 3.5 0 1 0 .01 0M17 7v.1',
  x: 'M5 5l14 14M19 5L5 19',
  cup: 'M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3',
  pin: 'M12 21c5-6 7-8 7-11a7 7 0 0 0-14 0c0 3 2 5 7 11zM12 7.5a2.5 2.5 0 1 0 .01 0',
};
const icon = (name, x, y, color, s = 1) => `<path transform="translate(${x} ${y}) scale(${s})" d="${ICON[name]}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;

function header(t) {
  const H = 70.92;
  const plate = (w, side) => {
    const x = side === 'left' ? 1 : -40;
    const end = side === 'right' ? w - 1 : w + 40;
    return `<rect x="${x}" y="1" width="${end - x}" height="${H - 2}" rx="24" fill="${t.page}" stroke="${t.line}"/>`;
  };
  const item = (w, label) => svg(w, H, label, plate(w) + text(w / 2, 42, 16, t.ink, label, 'text-anchor="middle"'));
  return {
    brand: svg(250, H, user.name, plate(250, 'left') + text(28, 46, 29, t.deep, USER, 'class="b" letter-spacing="-.5"') + `<path d="M114 25l-8 11 8 11M127 25l8 11-8 11" fill="none" stroke="${t.blue}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`),
    about: item(120, 'About'),
    stack: item(120, 'Stack'),
    repos: item(150, 'Repositories'),
    people: item(140, `${fmt(user.followers)} followers`),
    talk: svg(220, H, 'Start a project', plate(220, 'right') + `<rect x="8" y="12" width="200" height="48" rx="22" fill="${t.pill}"/>` + text(28, 42, 16, t.pillInk, 'Start a project', 'class="b"') + `<circle cx="184" cy="36" r="17" fill="${t.pillInk}"/><path class="go" d="M178 42l12-12M181 30h9v9" fill="none" stroke="${t.pill}" stroke-width="2.2" stroke-linecap="round"/>`, '.go{animation:go 2.4s ease-in-out infinite}@keyframes go{50%{transform:translate(2px,-2px)}}'),
  };
}

const NAV = [
  ['home', 'grid', 'Dashboard'],
  ['repositories', 'book', 'Repositories'],
  ['stars', 'star', 'Stars'],
  ['linkedin', 'link', 'LinkedIn'],
  ['instagram', 'cam', 'Instagram'],
  ['x', 'x', 'X'],
  ['coffee', 'cup', 'Buy me a coffee'],
];
function sidebar(t) {
  const W = 240;
  const field = `<rect x="0" y="-60" width="${W}" height="400" fill="${t.navy}"/>`;
  const out = {
    top: svg(W, px(32), 'Menu', `<rect width="${W}" height="120" rx="26" fill="${t.navy}"/>`),
    foot: svg(W, px(200), `${user.name}, building now`, `<rect y="-60" width="${W}" height="${60 + px(200)}" rx="26" fill="${t.navy}"/><path d="M28 132h184" stroke="${t.nav}" stroke-opacity=".35"/>` +
      `<clipPath id="a"><circle cx="50" cy="178" r="22"/></clipPath><image href="data:image/jpeg;base64,${avatar}" x="28" y="156" width="44" height="44" clip-path="url(#a)"/>` +
      text(84, 174, 16, '#ffffff', user.name, 'class="b"') + '<circle class="on" cx="89" cy="190" r="4" fill="#7ee2a8"/>' + text(99, 195, 14, t.nav, 'Building now'), '.on{animation:on 2s ease-in-out infinite}@keyframes on{50%{opacity:.3}}'),
  };
  NAV.forEach(([key, ic, label], i) => {
    out[key] = svg(W, px(44), label, field + (i ? '' : '<rect x="26" y="4" width="188" height="42" rx="11" fill="#ffffff" fill-opacity=".18"/>') + icon(ic, 40, 14, '#ffffff', 0.92) + text(74, 30.5, 16, '#ffffff', label));
  });
  return out;
}

// The phone version puts the wide left column on top and the two narrow ones below it.
function mainPanel(t, phone) {
  const W = phone ? 412 : 730;
  const H = phone ? 1391 : 640;
  const p = [];
  const css = [];
  const card = (x, y, w, h, fill = 'url(#g)') => p.push(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="14" fill="${fill}" stroke="${t.line}"/>`);
  p.push(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset=".35" stop-color="${t.tint2}"/><stop offset="1" stop-color="${t.tint}"/></linearGradient><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${t.blue}" stop-opacity=".35"/><stop offset="1" stop-color="${t.blue}" stop-opacity="0"/></linearGradient></defs>`);
  p.push(`<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="26" fill="${t.page}" stroke="${t.line}"/>`);

  if (phone) p.push('<g transform="translate(-3.97) scale(1.2208)">');

  // Greeting
  p.push(text(20, 54, 33, t.ink, 'Hello, I’m Ilkin!', 'class="b" letter-spacing="-.8"'), text(21, 80, 15, t.blue, 'Software development team lead at ButaSoft'));

  // Code genome: one rung per week, bead size = contributions of that week.
  card(18, 96, 308, 214, t.card);
  const maxWeek = Math.max(...weeks, 1);
  weeks.forEach((n, i) => {
    const x = r1(34 + i * 4.35);
    const amp = r1(50 - 16 * Math.sin((i / 51) * Math.PI));
    const size = r1(1.5 + 2.7 * Math.sqrt(n / maxWeek));
    const delay = `animation-delay:${r1(-i * 0.21)}s`;
    p.push(`<g transform="translate(${x} 192)"><path class="r" style="${delay}" d="M0 ${-amp}V${amp}" stroke="${t.pale}"/>` +
      `<circle class="s" style="--a:${amp}px;${delay}" r="${size}" fill="${t.pale}"/><circle class="s" style="--a:${-amp}px;${delay}" r="${size}" fill="${t.blue}"/></g>`);
  });
  css.push('.r{animation:r 3.3s ease-in-out infinite alternate}@keyframes r{from{transform:scaleY(1)}to{transform:scaleY(-1)}}.s{animation:s 3.3s ease-in-out infinite alternate}@keyframes s{from{transform:translateY(var(--a))}to{transform:translateY(calc(var(--a)*-1))}}');
  // The strand dissolves into code.
  [['{', 268, 158, 17], ['}', 300, 226, 18], ['</>', 272, 204, 13], [';', 290, 178, 18], ['=>', 288, 146, 13], ['( )', 268, 240, 12], ['0', 309, 190, 11], ['1', 265, 182, 11], ['&&', 296, 252, 11], ['#', 310, 164, 11]].forEach(([g, x, y, s], i) =>
    p.push(`<text class="c" style="animation-delay:${r1(-i * 0.7)}s;font-family:ui-monospace,Consolas,monospace" x="${x}" y="${y}" font-size="${s}" fill="${i % 3 ? t.blue : t.ink}">${esc(g)}</text>`));
  css.push('.c{animation:c 5s ease-in-out infinite}@keyframes c{0%,100%{opacity:.95;transform:translate(0,0)}50%{opacity:.25;transform:translate(7px,-6px)}}');
  p.push(text(32, 120, 14, t.ink, 'My code genome', 'class="b"'), text(32, 297, 12, t.soft, '52 weeks, one rung each. Bigger beads, busier weeks.'));

  // Languages
  card(18, 320, 308, 124);
  p.push(text(32, 346, 15, t.ink, 'Languages in public repositories', 'class="b"'));
  const top = langs.slice(0, 4);
  const shades = [t.deep, t.blue, '#86a6ec', t.pale];
  let bx = 32;
  top.forEach(([, n], i) => {
    const w = (280 * n) / langTotal;
    p.push(`<rect x="${r1(bx)}" y="360" width="${r1(Math.max(w - 2, 2))}" height="9" rx="3" fill="${shades[i]}"/>`);
    bx += w;
  });
  if (312 - bx > 3) p.push(`<rect x="${r1(bx)}" y="360" width="${r1(312 - bx)}" height="9" rx="3" fill="${t.line}"/>`);
  top.forEach(([name, n], i) => {
    const x = 32 + (i % 2) * 142;
    const y = 397 + Math.floor(i / 2) * 26;
    p.push(`<rect x="${x}" y="${y - 10}" width="11" height="11" rx="3" fill="${shades[i]}"/>`, text(x + 19, y, 14, t.ink, name), text(x + 122, y, 14, t.soft, n, 'text-anchor="end"'));
  });

  // Pulse: one beat per day.
  card(18, 454, 308, 168);
  p.push(text(32, 481, 15, t.ink, 'Contribution pulse', 'class="b"'), text(312, 481, 12.5, t.soft, 'last 30 days', 'text-anchor="end"'));
  p.push(`<path class="h" d="M43 519c-8-6-11-9-11-14a6 6 0 0 1 11-3 6 6 0 0 1 11 3c0 5-3 8-11 14z" fill="${t.heart}"/>`);
  p.push(`<text x="64" y="519" font-size="27" class="b" fill="${t.ink}">${fmt(sum(last30.slice(-7)))}<tspan font-size="13" font-weight="400" fill="${t.soft}" dx="5">in 7 days</tspan></text>`);
  const maxBeat = Math.max(...last30.map((d) => d.count), 1);
  const beat = `M32 556${last30.map((d, i) => { const a = 5 + 24 * Math.sqrt(d.count / maxBeat); return `L${r1(32 + i * 9.4)} 556l2 ${r1(-a)}l3 ${r1(a * 1.35)}l2 ${r1(-a * 0.35)}`; }).join('')}L312 556`;
  p.push(`<path d="${beat}" fill="none" stroke="${t.heart}" stroke-opacity=".28" stroke-width="1.5" stroke-linejoin="round"/><path class="e" pathLength="100" d="${beat}" fill="none" stroke="${t.heart}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
  css.push('.h{transform-origin:43px 508px;animation:h 1.2s ease-in-out infinite}@keyframes h{0%,40%,100%{transform:scale(1)}15%{transform:scale(1.18)}30%{transform:scale(1.05)}}.e{stroke-dasharray:22 200;animation:e 4s linear infinite}@keyframes e{from{stroke-dashoffset:22}to{stroke-dashoffset:-100}}');
  [[32, `${user.public_repos} public repos`, 'book'], [176, `${stars} stars`, 'star']].forEach(([x, label, ic]) => p.push(`<rect x="${x}" y="582" width="136" height="30" rx="9" fill="${t.card}"/>`, icon(ic, x + 9, 588, t.blue, 0.75), text(x + 34, 602, 13.5, t.ink, label)));

  if (phone) p.push('</g><g transform="translate(-318 751)">');

  // Contributions by year
  card(336, 18, 188, 158);
  p.push(text(350, 44, 15, t.ink, 'Contributions', 'class="b"'), `<text x="350" y="77" font-size="29" class="b" fill="${t.ink}">${fmt(lastYear.total)}<tspan font-size="13" font-weight="400" fill="${t.soft}" dx="5">in a year</tspan></text>`);
  const yp = scale(years.map((v) => v.n), 362, 100, 136, 38);
  p.push(`<path d="${smooth(yp)}L498 140L362 140Z" fill="url(#f)"/><path d="${smooth(yp)}" fill="none" stroke="${t.blue}" stroke-width="2"/>`);
  yp.forEach(([x, y], i) => p.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="3" fill="${t.card}" stroke="${t.blue}" stroke-width="2"/>`, text(r1(x), 162, 12, t.soft, `’${String(years[i].y).slice(2)}`, 'text-anchor="middle"')));

  // Main language ring
  card(336, 186, 188, 124);
  const share = Math.round((100 * langs[0][1]) / langTotal);
  p.push(text(350, 212, 14, t.soft, 'Main language'), text(350, 248, 30, t.ink, `${share}%`, 'class="b"'), text(350, 278, 14, t.ink, langs[0][0]), text(350, 296, 12.5, t.soft, 'of public repos'));
  p.push(`<g transform="rotate(-90 481 248)"><circle cx="481" cy="248" r="27" fill="none" stroke="${t.pale}" stroke-opacity=".45" stroke-width="7"/><circle class="o" cx="481" cy="248" r="27" fill="none" stroke="${t.blue}" stroke-width="7" stroke-linecap="round" pathLength="100" stroke-dasharray="${share} 100"/></g><path d="M473 248l6 6 11-12" fill="none" stroke="${t.blue}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`);
  css.push('.o{animation:o 1.6s ease-out}@keyframes o{from{stroke-dasharray:0 100}}');

  // Building now
  card(336, 320, 188, 302);
  p.push(text(350, 346, 15, t.ink, 'Building now', 'class="b"'));
  [['E-commerce', 'Online shops'], ['ERP modules', 'Internal tools'], ['Realtime apps', 'Node.js, Redis']].forEach(([a, b], i) => {
    const y = 376 + i * 42;
    p.push(text(350, y, 14.5, t.ink, a), text(350, y + 16, 12.5, t.soft, b), `<rect x="476" y="${y - 12}" width="36" height="20" rx="10" fill="${t.pill}"/><circle class="t" style="animation-delay:${i * 0.25}s" cx="502" cy="${y - 2}" r="7" fill="${t.pillInk}"/>`);
  });
  css.push('.t{animation:t .7s ease-out backwards}@keyframes t{from{transform:translateX(-16px)}}');
  p.push(`<path d="M350 500h160" stroke="${t.line}"/>`, text(350, 526, 15, t.ink, 'What I bring', 'class="b"'));
  [['E', 'Engineering'], ['S', 'Security, CTIA®'], ['L', 'Leadership']].forEach(([k, label], i) => {
    const y = 550 + i * 26;
    p.push(`<circle cx="360" cy="${y}" r="10" fill="${t.card}"/>`, text(360, y + 4.5, 12.5, t.blue, k, 'text-anchor="middle" class="b"'), text(379, y + 5, 14, t.ink, label));
  });

  // Latest public work
  card(534, 18, 178, 292);
  p.push(text(548, 44, 15, t.ink, 'Latest public work', 'class="b"'));
  latest.forEach((r, i) => {
    const y = 58 + i * 92;
    const name = r.name.length > 17 ? `${r.name.slice(0, 16)}…` : r.name;
    p.push(`<rect x="544" y="${y}" width="158" height="82" rx="11" fill="${t.card}"/>`, text(556, y + 23, 14.5, t.ink, name, 'class="b"'), text(556, y + 41, 13, t.blue, r.language ?? 'Repository'), text(556, y + 66, 12.5, t.soft, day(r.pushed_at)), `<circle cx="686" cy="${y + 62}" r="5" fill="${t.blue}"/>`);
  });
  p.push(`<rect x="544" y="246" width="158" height="52" rx="11" fill="${t.tint}"/>`, icon('pin', 552, 260, t.blue), text(584, 268, 14, t.ink, 'Baku', 'class="b"'), text(584, 286, 12.5, t.soft, 'Azerbaijan, GMT+4'));

  // Monthly curve
  card(534, 320, 178, 302);
  const monthName = (k, m = 'short') => new Date(`${k}-15`).toLocaleDateString('en-GB', { month: m, timeZone: 'UTC' }).slice(0, m === 'short' ? 3 : undefined);
  const peak = months.reduce((a, b) => (b[1] > a[1] ? b : a));
  const mp = scale(months.map(([, n]) => n), 554, 420, 138, 140);
  p.push(text(548, 346, 15, t.ink, 'Last six months', 'class="b"'), text(548, 370, 13, t.soft, `Peak: ${fmt(peak[1])} in ${monthName(peak[0], 'long')}`));
  mp.forEach(([x]) => p.push(`<path d="M${r1(x)} 410V566" stroke="${t.line}"/>`));
  p.push(`<path d="${smooth(mp)}L692 566L554 566Z" fill="url(#f)"/><path d="${smooth(mp)}" fill="none" stroke="${t.blue}" stroke-width="2.2"/><circle r="5.5" fill="${t.blue}" stroke="${t.card}" stroke-width="2"><animateMotion dur="7s" repeatCount="indefinite" keyPoints="0;1;0" keyTimes="0;.5;1" calcMode="linear" path="${smooth(mp)}"/></circle>`);
  months.forEach(([k], i) => p.push(text(r1(mp[i][0]), 588, 12, i === months.length - 1 ? t.ink : t.soft, monthName(k), 'text-anchor="middle"')));
  p.push(text(548, 610, 12, t.soft, `Updated ${day(today)}`));

  if (phone) p.push('</g>');

  return svg(W, H, `Dashboard: ${fmt(lastYear.total)} contributions in the last year, ${user.public_repos} public repositories, main language ${langs[0][0]}`, p.join(''), css.join(''));
}

function stack(t, phone) {
  const groups = [
    ['Frontend', ['React', 'JavaScript', 'HTML', 'SCSS', 'Bootstrap']],
    ['Backend', ['Node.js', 'Go', 'C#', 'PHP']],
    ['Data', ['MySQL', 'Redis']],
    ['Tools', ['Git', 'Linux', 'Postman', 'VS Code']],
  ];
  const w = 238;
  const body = groups.map(([name, items], g) => {
    const x = phone ? (g % 2) * 254 : g * 254;
    const y = phone && g > 1 ? 236 : 0;
    const ink = g ? t.ink : '#ffffff';
    return `<g transform="translate(0 ${y})"><rect x="${x + 0.5}" y=".5" width="${w - 1}" height="219" rx="18" fill="${g ? t.page : t.navy}" stroke="${g ? t.line : t.navy}"/>` + text(x + 20, 36, 18, ink, name, 'class="b"') +
      items.map((s, i) => `<circle class="p" style="animation-delay:${r1((g + i) * 0.3)}s" cx="${x + 25}" cy="${62 + i * 31}" r="4" fill="${g ? t.blue : '#ffffff'}"/>` + text(x + 40, 67 + i * 31, 16, ink, s)).join('') + '</g>';
  }).join('');
  return svg(phone ? 492 : 1000, phone ? 456 : 220, `Stack: ${groups.flatMap(([, i]) => i).join(', ')}`, body, '.p{animation:p 3s ease-in-out infinite}@keyframes p{50%{opacity:.25}}');
}

for (const [name, t] of Object.entries(THEMES)) {
  mkdirSync(new URL(`${name}/`, OUT), { recursive: true });
  const files = { main: mainPanel(t), stack: stack(t), 'main-phone': mainPanel(t, true), 'stack-phone': stack(t, true) };
  for (const [k, v] of Object.entries(header(t))) files[`header-${k}`] = v;
  for (const [k, v] of Object.entries(sidebar(t))) files[`side-${k}`] = v;
  for (const [k, v] of Object.entries(files)) writeFileSync(new URL(`${name}/${k}.svg`, OUT), v);
}
console.log({ total: lastYear.total, years, weeks: weeks.length, months, langs, latest: latest.map((r) => r.name), stars, today });
