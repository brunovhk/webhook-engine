// Generates the ERD (prisma/ERD.md) and copies it into the README, between the
// erd markers. Run it with `npm run docs:erd`.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const generated = spawnSync('npx', ['prisma', 'generate'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, DISABLE_ERD: 'false' },
});
if (generated.status !== 0) {
  process.exit(generated.status ?? 1);
}

const START = '<!-- erd:start -->';
const END = '<!-- erd:end -->';

const readme = readFileSync('README.md', 'utf8');
const erd = readFileSync('prisma/ERD.md', 'utf8').trim();

const start = readme.indexOf(START);
const end = readme.indexOf(END);
if (start === -1 || end < start) {
  throw new Error(`README.md needs ${START} and ${END} markers, in that order`);
}

writeFileSync(
  'README.md',
  `${readme.slice(0, start + START.length)}\n${erd}\n${readme.slice(end)}`,
);
