// npm run balance -- [location ...] [--mode story|hard|both] [--shifts 1-10] [--seeds 4] [--workers 3] [--out file.json]
// Simulated players work through the shifts and the table says whether each location plays as it should.
// See docs/adding-levels.md. This never ships with the game and isn't part of the unit tests.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { build } from 'vite';

const { values: opt, positionals: wanted } = parseArgs({
  allowPositionals: true,
  options: {
    mode: { type: 'string', default: 'story' }, shifts: { type: 'string', default: '1-30' }, seeds: { type: 'string', default: '4' },
    workers: { type: 'string', default: '3' }, out: { type: 'string' },
  },
});
const root = resolve(import.meta.dirname, '../..');
const dir = join(root, 'node_modules/.cache/balance-' + process.pid);
mkdirSync(dir, { recursive: true });
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
await build({
  root, configFile: false, logLevel: 'warn', publicDir: false,
  build: {
    ssr: true, outDir: dir, minify: false, target: 'node22',
    rollupOptions: { input: { worker: join(root, 'scripts/balance/worker.ts'), data: join(root, 'src/data/index.ts'), curve: join(root, 'scripts/balance/curve.ts') } },
  },
});
const load = name => import(pathToFileURL(join(dir, name + '.js')));
const [{ LEVELS, VENUE_LIST }, { checkCurve, checkUnique }] = await Promise.all([load('data'), load('curve')]);

const unknown = wanted.filter(id => !VENUE_LIST.some(v => v.id === id));
const [from, to = from] = opt.shifts.split('-').map(Number), seeds = Number(opt.seeds), modes = opt.mode === 'both' ? ['story', 'hard'] : [opt.mode];
if (unknown.length || !modes.every(m => m === 'story' || m === 'hard') || !(from >= 1 && to >= from && seeds >= 1)) {
  console.error('Use: npm run balance -- [' + VENUE_LIST.map(v => v.id).join(' | ') + '] [--mode story|hard|both] [--shifts 1-10] [--seeds 4]');
  process.exit(2);
}
const venues = VENUE_LIST.filter(v => !wanted.length || wanted.includes(v.id));
const levels = LEVELS.filter(l => venues.some(v => v.id === l.venueId) && l.shiftNumber >= from && l.shiftNumber <= to);
const jobs = [];
for (const mode of modes) for (const l of levels) for (const kit of ['none', 'typical', 'full']) {
  for (const skill of ['weak', 'average', 'strong']) for (let seed = 1; seed <= seeds; seed++) {
    jobs.push({ level: (mode === 'hard' ? 'extreme_' : '') + l.id, skill, kit, seed, mode });
  }
  // Somebody who has lost this shift five times already.
  if (kit === 'typical' && mode === 'story') for (let seed = 1; seed <= seeds; seed++) jobs.push({ level: l.id, skill: 'weak', kit, seed, mode, losses: 5 });
}
console.log(jobs.length + ' simulated shifts...');
const plays = [];
let next = 0;
await Promise.all(Array.from({ length: Math.max(1, Number(opt.workers)) }, () => new Promise((done, fail) => {
  const worker = new Worker(pathToFileURL(join(dir, 'worker.js')));
  const give = () => (next < jobs.length ? worker.postMessage(jobs[next++]) : void worker.terminate().then(done));
  worker.on('message', play => { plays.push(play); give(); });
  worker.on('error', fail);
  give();
})));
if (opt.out) writeFileSync(opt.out, JSON.stringify(plays));

const percent = (list, test) => Math.round(100 * list.filter(test).length / Math.max(1, list.length));
const won = p => p.won, three = p => p.stars === 3;
const RULES = {
  story: [
    ['An average player wins', 'typical', 'average', won, 90, 100],
    ['... and gets three stars', 'typical', 'average', three, 30, 70],
    ['A strong player gets three stars', 'typical', 'strong', three, 50, 95],
    ['A weak player wins', 'typical', 'weak', won, 55, 100],
    ['... after five losses', 'typical', 'retry', won, 75, 100],
    ['Average wins with no upgrades', 'none', 'average', won, 75, 100],
    ['Average wins with everything', 'full', 'average', won, 94, 100],
    ['... and gets three stars', 'full', 'average', three, 60, 99],
  ],
  hard: [
    ['An average player wins', 'typical', 'average', won, 80, 100],
    ['... and gets three stars', 'typical', 'average', three, 8, 50],
    ['A strong player gets three stars', 'typical', 'strong', three, 25, 85],
    ['Average wins with everything', 'full', 'average', won, 90, 100],
    ['... and gets three stars', 'full', 'average', three, 50, 99],
  ],
};
let bad = 0;
const verdict = ok => (ok ? 'ok  ' : (bad++, 'FAIL'));
for (const mode of modes) {
  for (const venue of venues) {
    const mine = plays.filter(p => p.mode === mode && p.venue === venue.id);
    console.log('\n' + venue.name + ', ' + (mode === 'hard' ? 'Hard' : 'Story') + ', shifts ' + from + '-' + to);
    for (const [name, kit, skill, test, low, high] of RULES[mode]) {
      const set = mine.filter(p => p.kit === kit && (skill === 'retry' ? p.losses : !p.losses && p.skill === skill));
      const value = percent(set, test);
      console.log('  ' + verdict(value >= low && value <= high) + ' ' + name.padEnd(34) + String(value).padStart(4) + '%   should be ' + low + '-' + high + '%');
    }
    const walls = levels.filter(l => l.venueId === venue.id).filter(l => {
      const set = mine.filter(p => p.n === l.shiftNumber && p.kit === 'typical' && p.skill === 'average');
      return percent(set, won) < 60;
    });
    console.log('  ' + verdict(!walls.length) + ' No shift stops an average player' + (walls.length ? ': look at ' + walls.map(l => l.shiftNumber).join(', ') : ''));
  }
}

console.log('\nDifficulty curve and repeats, all locations');
const places = VENUE_LIST.map(venue => ({ venue, levels: LEVELS.filter(l => l.venueId === venue.id) }));
const problems = [...checkCurve(places), ...checkUnique(places)];
bad += problems.length;
console.log(problems.length ? problems.map(p => '  FAIL ' + p).join('\n') : '  ok');
console.log('\n' + (bad ? bad + ' to look at.' : 'All good.') + ' These are simulated players: have a person try the shifts too.');
process.exitCode = bad ? 1 : 0;
