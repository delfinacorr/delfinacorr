import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEME = (process.env.GRAPH_THEME || 'dark').toLowerCase();
const OUT = process.env.GRAPH_OUT || path.join(ROOT, 'assets', 'name-graph.svg');
const LOGIN = process.env.GITHUB_USER || 'delfinacorr';
const NAME = (process.env.GRAPH_NAME || 'DELFINA').toUpperCase();

const CELL = 23;
const PITCH = 28.6;
const ORIGIN_X = 2;
const ORIGIN_Y = 6;
const THEMES = {
  light: {
    bg: null,
    empty: '#ECEBFA',
    letter: '#4F46E5',
    levels: ['#ECEBFA', '#C7C9FB', '#8F8DF3', '#6366F1', '#4F46E5'],
  },
  dark: {
    bg: '#0D1117',
    empty: '#1B1F2B',
    letter: '#6D66F4',
    levels: ['#1B1F2B', '#413C9C', '#524DBF', '#5F58D7', '#6D66F4'],
  },
};
const PALETTE = THEMES[THEME] || THEMES.light;
const EMPTY = PALETTE.empty;
const LETTER = PALETTE.letter;
const LEVELS = PALETTE.levels;

const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
};

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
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

function levelOf(count) {
  if (count <= 0) return 0;
  if (count < 3) return 1;
  if (count < 6) return 2;
  if (count < 10) return 3;
  return 4;
}

function cellX(col) {
  return ORIGIN_X + col * PITCH;
}

function cellY(row) {
  return ORIGIN_Y + row * PITCH;
}

async function fetchWeeks(login) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'delfinacorr-name-graph',
      },
      body: JSON.stringify({ query: QUERY, variables: { login } }),
    });
    if (!response.ok) throw new Error(`GitHub GraphQL HTTP ${response.status}`);
    const raw = await response.json();
    if (raw.errors?.length) throw new Error(raw.errors.map((error) => error.message).join('; '));
    return raw.data.user.contributionsCollection.contributionCalendar.weeks;
  }

  const result = spawnSync(
    'gh',
    ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `login=${login}`],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(result.stderr || 'gh api graphql failed');
  return JSON.parse(result.stdout).data.user.contributionsCollection.contributionCalendar.weeks;
}

function buildGrid(weeks) {
  return weeks.map((week, col) => {
    const rows = Array.from({ length: 7 }, () => ({ col, row: 0, count: 0, date: '' }));
    for (const day of week.contributionDays) {
      const row = new Date(`${day.date}T00:00:00Z`).getUTCDay();
      rows[row] = { col, row, count: day.contributionCount, date: day.date };
    }
    return rows.map((cell, row) => ({ ...cell, row }));
  });
}

function letterCells(name, cols) {
  const glyphs = [...name].map((ch) => {
    if (!GLYPHS[ch]) throw new Error(`No glyph for ${ch}`);
    return GLYPHS[ch];
  });
  const gap = 1;
  const width = glyphs.reduce((sum, glyph) => sum + glyph[0].length, 0) + gap * (glyphs.length - 1);
  const startCol = Math.max(0, Math.floor((cols - width) / 2));
  const cells = [];
  let col = startCol;
  for (const glyph of glyphs) {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < glyph[r].length; c += 1) {
        if (glyph[r][c] === '1') cells.push({ col: col + c, row: r });
      }
    }
    col += glyph[0].length + gap;
  }
  return { cells, startCol, width };
}

function assignSources(targets, sources) {
  const unused = sources.map((cell, index) => ({ ...cell, index }));
  return targets.map((target) => {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < unused.length; i += 1) {
      const dist = Math.hypot(unused[i].col - target.col, unused[i].row - target.row);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    const source = unused.splice(best, 1)[0] || target;
    return { target, source };
  });
}

function buildSvg(weeks, name) {
  const grid = buildGrid(weeks);
  const cols = grid.length;
  const width = Math.ceil(ORIGIN_X * 2 + cols * PITCH);
  const height = 212;
  const { cells: targets } = letterCells(name, cols);
  const sources = grid.flat().filter((cell) => cell.count > 0);
  const pairs = assignSources(targets, sources.length ? sources : targets);
  const used = new Set(pairs.map((pair) => `${pair.source.col},${pair.source.row}`));

  const background = grid.flat().map((cell) => (
    `<rect x="${cellX(cell.col).toFixed(1)}" y="${cellY(cell.row).toFixed(1)}" width="${CELL}" height="${CELL}" rx="5" fill="${EMPTY}"/>`
  )).join('');

  const fades = grid.flat()
    .filter((cell) => cell.count > 0 && !used.has(`${cell.col},${cell.row}`))
    .map((cell, index) => {
      const delay = ((index % 18) * 0.04).toFixed(2);
      return `<rect class="f" style="animation-delay:${delay}s" x="${cellX(cell.col).toFixed(1)}" y="${cellY(cell.row).toFixed(1)}" width="${CELL}" height="${CELL}" rx="5" fill="${LEVELS[levelOf(cell.count)]}"/>`;
    }).join('');

  const movers = pairs.map((pair, index) => {
    const tx = cellX(pair.target.col);
    const ty = cellY(pair.target.row);
    const dx = cellX(pair.source.col) - tx;
    const dy = cellY(pair.source.row) - ty;
    const delay = ((index % 24) * 0.03).toFixed(2);
    const color = LEVELS[levelOf(pair.source.count || 1)];
    return `<rect class="m" style="--x:${dx.toFixed(1)}px;--y:${dy.toFixed(1)}px;--c:${color};animation-delay:${delay}s" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" width="${CELL}" height="${CELL}" rx="5" fill="${LETTER}"/>`;
  }).join('');

  const bg = PALETTE.bg
    ? `<rect width="${width}" height="${height}" fill="${PALETTE.bg}"/>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${name}, written with my contribution graph">
  <title>${name}, written with my contribution graph</title>
  <style>
    .m{animation:m 13s cubic-bezier(.65,0,.2,1) infinite both}
    @keyframes m{0%,14%{transform:translate(var(--x),var(--y));fill:var(--c)}26%,88%{transform:none;fill:${LETTER}}98%,100%{transform:translate(var(--x),var(--y));fill:var(--c)}}
    .f{opacity:0;animation:f 13s ease-in-out infinite both}
    @keyframes f{0%,14%{opacity:1}20%,92%{opacity:0}99%,100%{opacity:1}}
    @media (prefers-reduced-motion:reduce){*{animation:none!important}.f{opacity:0}.m{transform:none;fill:${LETTER}}}
  </style>
  ${bg}
  ${background}
  ${fades}
  ${movers}
</svg>
`;
}

const weeks = await fetchWeeks(LOGIN);
const svg = buildSvg(weeks, NAME);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, svg);
console.log(JSON.stringify({ login: LOGIN, name: NAME, weeks: weeks.length, out: OUT }, null, 2));
