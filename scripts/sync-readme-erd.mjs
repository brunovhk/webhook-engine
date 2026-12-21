// Copies the Prisma-generated ERD (prisma/ERD.md) into the README, between the
// erd markers. Run through `npm run docs:erd`, which generates the ERD first.
import { readFileSync, writeFileSync } from 'node:fs';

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
