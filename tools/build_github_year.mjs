import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'github-year.svg');
const README = path.join(ROOT, 'README.md');
const LOGIN = process.env.GITHUB_USER || 'delfinacorr';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
          }
        }
      }
    }
  }
}`;

function formatNumber(n) {
  return n.toLocaleString('en-US');
}

async function fetchCalendar(login) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'delfinacorr-github-year',
      },
      body: JSON.stringify({ query: QUERY, variables: { login } }),
    });
    if (!response.ok) {
      throw new Error(`GitHub GraphQL HTTP ${response.status}`);
    }
    return response.json();
  }

  const result = spawnSync(
    'gh',
    ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `login=${login}`],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || 'gh api graphql failed');
  }
  return JSON.parse(result.stdout);
}

function statsFrom(days, total) {
  const monthly = Array.from({ length: 12 }, () => 0);
  const year = days[days.length - 1].date.slice(0, 4);
  for (const day of days) {
    if (day.date.startsWith(year)) monthly[Number(day.date.slice(5, 7)) - 1] += day.contributionCount;
  }

  let longest = 0;
  let run = 0;
  for (const day of days) {
    if (day.contributionCount > 0) {
      run += 1;
      longest = Math.max(longest, run);
    } else {
      run = 0;
    }
  }

  let current = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (days[i].contributionCount > 0) current += 1;
    else break;
  }

  const active = days.filter((day) => day.contributionCount > 0).length;
  const busiest = days.reduce((best, day) => (day.contributionCount > best.contributionCount ? day : best));
  const peak = Math.max(...monthly);
  const peakIndex = monthly.indexOf(peak);
  const currentMonth = Number(days[days.length - 1].date.slice(5, 7)) - 1;

  return {
    total,
    monthly,
    year,
    current,
    longest,
    active,
    daysInYear: days.length,
    busiest: busiest.contributionCount,
    peak,
    peakIndex,
    currentMonth,
  };
}

function barHeight(value, peak) {
  if (peak <= 0) return 4;
  if (value <= 0) return 4;
  return Math.max(8, Math.round((value / peak) * 140));
}

function buildSvg(stats) {
  const bars = stats.monthly.map((value, index) => {
    const x = 40 + index * 47.5;
    const height = barHeight(value, stats.peak);
    const y = 292 - height;
    const isPeak = index === stats.peakIndex;
    const isCurrent = index === stats.currentMonth && !isPeak;
    const fill = isPeak ? '#2f55ff' : isCurrent ? '#c9c9c4' : '#111111';
    const delay = (2.2 + index * 0.07).toFixed(2);
    const labelX = x + 18.75;
    const peakLabel = isPeak
      ? `<text class="p" style="animation-delay:3.2s" x="${labelX.toFixed(1)}" y="${(y - 10).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, Consolas, 'Geist Mono', monospace" font-size="11" fill="#2f55ff">${formatNumber(value)}</text>`
      : '';
    return `<rect class="g" style="animation-delay:${delay}s" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="37.5" height="${height}" rx="4" fill="${fill}"><title>${MONTHS[index]}: ${formatNumber(value)}</title></rect><text class="f" style="animation-delay:${delay}s" x="${labelX.toFixed(1)}" y="314" text-anchor="middle" font-family="ui-monospace, Consolas, 'Geist Mono', monospace" font-size="11" fill="#6e6e73">${MONTHS[index]}</text>${peakLabel}`;
  }).join('');

  const streakNote = stats.current === stats.longest
    ? 'current streak, and the longest'
    : `current streak · longest ${formatNumber(stats.longest)}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="880" height="352" viewBox="0 0 880 352" role="img" aria-label="${formatNumber(stats.total)} contributions in the last year, ${stats.current}-day streak">
  <title>${formatNumber(stats.total)} contributions in the last year, ${stats.current}-day streak</title>
  <style>
    @keyframes rise{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
    @keyframes fade{from{opacity:0}to{opacity:1}}
    @keyframes grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
    @keyframes pop{0%{opacity:0;transform:scale(.3)}70%{opacity:1;transform:scale(1.15)}100%{opacity:1;transform:none}}
    .r{opacity:1;animation:rise .8s cubic-bezier(.2,.7,.2,1) both;transform-box:fill-box}
    .f{opacity:1;animation:fade .9s ease-out both}
    .g{transform-box:fill-box;transform-origin:bottom;animation:grow .8s cubic-bezier(.2,.7,.2,1) both}
    .p{opacity:1;transform-box:fill-box;transform-origin:center;animation:pop .4s ease-out both}
    @media (prefers-reduced-motion: reduce){.r,.f,.g,.p{animation:none!important;opacity:1!important;transform:none!important}}
  </style>
  <rect width="880" height="340" rx="14" fill="#f3f3f1"/>
  <text class="f" style="animation-delay:1.90s" x="40" y="58" font-family="ui-monospace, Consolas, 'Geist Mono', monospace" font-size="12" letter-spacing="1" fill="#6e6e73">THE LAST 12 MONTHS ON GITHUB</text>
  <text class="r" style="animation-delay:2.00s" x="38" y="114" font-family="Georgia, 'Instrument Serif', serif" font-size="52" fill="#111111">${formatNumber(stats.total)} <tspan font-style="italic">contributions</tspan></text>
  ${bars}
  <g class="r" style="animation-delay:2.60s">
    <text x="650" y="104" font-family="Georgia, 'Instrument Serif', serif" font-size="40" fill="#111111">${formatNumber(stats.current)} <tspan font-style="italic">days</tspan></text>
    <text x="650" y="128" font-family="Segoe UI, system-ui, sans-serif" font-size="13" fill="#6e6e73">${streakNote}</text>
  </g>
  <rect class="f" style="animation-delay:2.60s" x="650" y="148" width="190" height="1" fill="#dcdcd7"/>
  <g class="r" style="animation-delay:2.75s">
    <text x="650" y="196" font-family="Georgia, 'Instrument Serif', serif" font-size="40" fill="#111111">${formatNumber(stats.active)}<tspan fill="#8e8e93"> / ${stats.daysInYear}</tspan></text>
    <text x="650" y="220" font-family="Segoe UI, system-ui, sans-serif" font-size="13" fill="#6e6e73">days with a commit</text>
  </g>
  <rect class="f" style="animation-delay:2.60s" x="650" y="240" width="190" height="1" fill="#dcdcd7"/>
  <g class="r" style="animation-delay:2.90s">
    <text x="650" y="288" font-family="Georgia, 'Instrument Serif', serif" font-size="40" fill="#111111">${formatNumber(stats.busiest)}</text>
    <text x="650" y="312" font-family="Segoe UI, system-ui, sans-serif" font-size="13" fill="#6e6e73">on the busiest day</text>
  </g>
</svg>
`;
}

function updateReadmeAlt(stats) {
  if (!fs.existsSync(README)) return;
  const alt = `${formatNumber(stats.total)} contributions in the last year on GitHub, ${stats.current}-day current streak`;
  const next = fs.readFileSync(README, 'utf8').replace(
    /!\[.*?\]\(\.\/assets\/github-year\.svg\)/,
    `![${alt}](./assets/github-year.svg)`,
  ).replace(
    /alt="[^"]*contributions in the last year on GitHub[^"]*"/,
    `alt="${alt}"`,
  );
  fs.writeFileSync(README, next);
}

const raw = await fetchCalendar(LOGIN);
if (raw.errors?.length) {
  throw new Error(raw.errors.map((error) => error.message).join('; '));
}

const calendar = raw.data.user.contributionsCollection.contributionCalendar;
const days = calendar.weeks.flatMap((week) => week.contributionDays);
const stats = statsFrom(days, calendar.totalContributions);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, buildSvg(stats));
updateReadmeAlt(stats);
console.log(JSON.stringify({ login: LOGIN, ...stats }, null, 2));
