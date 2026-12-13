import {readFile, writeFile, rename, stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

export const competitions = {pretend:151286, razvitie:151287, start:151288};
const norm = value => String(value ?? '').toLowerCase().replace(/ё/g, 'е').trim().replace(/\s+/g, ' ');
const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function syncOptions(args = []) {
  let mode = 'incremental', recentDays = 14, explicitMode;
  const ids = new Set();
  for (const arg of args) {
    if (/^--game=\d+$/.test(arg) && validId(arg.slice(7))) ids.add(Number(arg.slice(7)));
    else if (/^--mode=(incremental|recent|all)$/.test(arg) || arg === '--all') {
      const next = arg === '--all' ? 'all' : arg.slice(7);
      if (explicitMode && explicitMode !== next) throw Error('Укажите один режим обновления карточек');
      explicitMode = mode = next;
    } else if (/^--recent-days=\d+$/.test(arg)) {
      recentDays = Number(arg.slice(14));
      if (recentDays < 1 || recentDays > 3650) throw Error('Период обновления: от 1 до 3650 дней');
      if (explicitMode && explicitMode !== 'recent') throw Error('Период применяется только к режиму recent');
      explicitMode = mode = 'recent';
    } else if (arg === '--refresh-media') {
      // Самостоятельный запуск этого прежнего флага обновляет и существующие карточки.
    } else throw Error(`Неизвестный параметр обновления: ${arg}`);
  }
  if (args.includes('--refresh-media') && !explicitMode) mode = 'all';
  return {mode, recentDays, ids};
}

function matchesPublication(snapshot, entry, game, kind) {
  if (snapshot?.version !== 1 || String(snapshot.gameId) !== String(entry.gameId)
    || snapshot.date !== entry.date || snapshot.division !== entry.division) return false;
  const teams = kind === 'match' ? snapshot.stats?.teams : snapshot.teams;
  if (!Array.isArray(teams) || teams.length !== 2 || !Array.isArray(game.teams) || game.teams.length !== 2) return false;
  if (teams.some((team, i) => !team || !game.teams[i] || norm(team.name) !== norm(game.teams[i].name)
    || (Number.isFinite(game.teams[i].score) && team.score !== game.teams[i].score))) return false;
  return kind === 'match'
    ? Array.isArray(snapshot.stats.periods) && snapshot.stats.periods.length >= 4
      && snapshot.stats.periods.every(period => /^\d+\s*:\s*\d+$/.test(period))
      && Array.isArray(snapshot.stats.metrics) && snapshot.stats.metrics.length === 5
      && snapshot.stats.metrics.every(metric => metric?.label && Array.isArray(metric.values) && metric.values.length === 2)
      && Array.isArray(snapshot.stats.leaders) && snapshot.stats.leaders.length === 3
      && snapshot.stats.leaders.every(leader => leader?.label && Array.isArray(leader.players) && leader.players.length === 2 && leader.players.every(player => player && typeof player === 'object'))
    : teams.every(team => Array.isArray(team.players) && team.players.every(player => player && typeof player === 'object'));
}

async function mediaAvailable(root, snapshot, kind) {
  const teams = kind === 'match' ? snapshot.stats.teams : snapshot.teams;
  const people = kind === 'match' ? snapshot.stats.leaders.flatMap(leader => leader.players ?? []) : teams.flatMap(team => team.players);
  const files = [...teams.map(team => team.logo), ...people.map(player => player.photo)].filter(Boolean);
  for (const file of new Set(files)) {
    if (typeof file !== 'string' || !file.startsWith('assets/cards/') || file.includes('\\') || file.split('/').includes('..')) return false;
    const info = await stat(path.join(root, file)).catch(() => null);
    if (!info?.isFile() || info.size <= 100) return false;
  }
  return true;
}

/** Выбирает сетевые запросы по содержимому публикации, а не времени изменения файлов Git. */
export async function planCardSync({root, kind, args = [], now = new Date()}) {
  if (!['player', 'match'].includes(kind)) throw Error('Неизвестный вид карточек');
  const options = syncOptions(args);
  const today = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Yekaterinburg', year:'numeric', month:'2-digit', day:'2-digit'}).format(now);
  const index = JSON.parse(await readFile(path.join(root, 'games/index.json'), 'utf8'));
  const queue = [];
  let skipped = 0, seeded = 0;
  for (const entry of index) {
    if (!Object.hasOwn(competitions, entry.division) || !validId(entry.gameId) || (options.ids.size && !options.ids.has(Number(entry.gameId)))) continue;
    const game = JSON.parse(await readFile(path.join(root, `games/${entry.gameId}.json`), 'utf8'));
    const sourceHash = digest({entry, game});
    const file = path.join(root, `${kind === 'player' ? 'cards' : 'match-cards'}/${entry.gameId}.json`);
    const snapshot = await readFile(file, 'utf8').then(JSON.parse).catch(error => {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    });
    const age = (Date.parse(today) - Date.parse(entry.date)) / 86400000;
    const force = options.mode === 'all' || options.ids.size > 0
      || (options.mode === 'recent' && age >= 0 && age < options.recentDays);
    const current = matchesPublication(snapshot, entry, game, kind) && await mediaAvailable(root, snapshot, kind);
    if (force || !current || (snapshot.sourceHash && snapshot.sourceHash !== sourceHash)) {
      queue.push({entry, sourceHash});
      continue;
    }
    // Первый переход на выборочный режим: существующий корректный кэш не скачиваем заново.
    if (!snapshot.sourceHash) {
      await writeFile(file + '.tmp', JSON.stringify({...snapshot, sourceHash}, null, 2) + '\n');
      await rename(file + '.tmp', file);
      seeded++;
    }
    skipped++;
  }
  return {queue, skipped, seeded, mode:options.mode};
}
