const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtemp, mkdir, writeFile, readFile, rm} = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const load = () => import('../scripts/card-sync-plan.mjs');
const now = new Date('2026-12-14T12:00:00Z');
const json = async (root, file, value) => {
  const target = path.join(root, file);
  await mkdir(path.dirname(target), {recursive:true});
  await writeFile(target, JSON.stringify(value));
};
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ubl-card-sync-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const entries = [
    {gameId:1, date:'2026-10-31', division:'pretend'},
    {gameId:2, date:'2026-12-05', division:'start'},
    {gameId:3, date:'2026-12-14', division:'razvitie'},
  ];
  await json(root, 'games/index.json', entries);
  for (const entry of entries) {
    const teams = [{name:'Дом', score:70, players:[], logo:''}, {name:'Гости', score:60, players:[], logo:''}];
    await json(root, `games/${entry.gameId}.json`, {...entry, title:'Дом — Гости', teams});
    await json(root, `cards/${entry.gameId}.json`, {version:1, ...entry, teams});
    await json(root, `match-cards/${entry.gameId}.json`, {version:1, ...entry, stats:{
      teams, periods:['20:10', '20:20', '15:15', '15:15'],
      metrics:Array.from({length:5}, (_, i) => ({label:'Metric '+i, values:[1, 2]})),
      leaders:Array.from({length:3}, (_, i) => ({label:'Leader '+i, players:[{photo:''}, {photo:''}]})),
    }});
  }
  return {root, entries};
}
const ids = plan => plan.queue.map(row => row.entry.gameId);

for (const kind of ['player', 'match']) {
  const folder = kind === 'player' ? 'cards' : 'match-cards';
  test(`${kind}: первый запуск использует прежний кэш, повторный не меняет файлы и не зависит от дизайна`, async t => {
    const {root} = await fixture(t), {planCardSync} = await load();
    const initial = await planCardSync({root, kind, now});
    assert.deepEqual(ids(initial), []);
    assert.equal(initial.seeded, 3);
    assert.equal(initial.skipped, 3);
    const before = await readFile(path.join(root, `${folder}/1.json`), 'utf8');
    assert.match(JSON.parse(before).sourceHash, /^[a-f0-9]{64}$/);
    await writeFile(path.join(root, 'app.js'), '// Changed design');
    const next = await planCardSync({root, kind, now});
    assert.deepEqual(ids(next), []);
    assert.equal(next.seeded, 0);
    assert.equal(await readFile(path.join(root, `${folder}/1.json`), 'utf8'), before);
  });

  test(`${kind}: новые и изменённые публикации выбираются, остальные остаются в кэше`, async t => {
    const {root, entries} = await fixture(t), {planCardSync} = await load();
    await planCardSync({root, kind, now});
    const file = path.join(root, 'games/1.json');
    const game = JSON.parse(await readFile(file, 'utf8'));
    game.teams[0].players.push({name:'Новый игрок', points:10});
    await json(root, 'games/1.json', game);
    await json(root, 'games/index.json', [...entries, {...entries[2], gameId:4}]);
    await json(root, 'games/4.json', {...game, gameId:4, date:entries[2].date});
    const result = await planCardSync({root, kind, now});
    assert.deepEqual(ids(result), [1, 4]);
    assert.equal(result.skipped, 2);
  });

  test(`${kind}: отсутствующий, повреждённый или не совпадающий с матчем кэш обновляется`, async t => {
    const {root} = await fixture(t), {planCardSync} = await load();
    await rm(path.join(root, `${folder}/1.json`));
    await writeFile(path.join(root, `${folder}/2.json`), '{broken');
    const file = path.join(root, `${folder}/3.json`);
    const snapshot = JSON.parse(await readFile(file, 'utf8'));
    (kind === 'player' ? snapshot.teams : snapshot.stats.teams)[0].score++;
    await json(root, `${folder}/3.json`, snapshot);
    assert.deepEqual(ids(await planCardSync({root, kind, now})), [1, 2, 3]);
    (kind === 'player' ? snapshot.teams : snapshot.stats.teams)[0] = null;
    await json(root, `${folder}/3.json`, snapshot);
    assert.deepEqual(ids(await planCardSync({root, kind, now})), [1, 2, 3]);
  });

  test(`${kind}: плановое обновление проверяет недавние матчи, ручное all — все, game — только заданный`, async t => {
    const {root} = await fixture(t), {planCardSync} = await load();
    await planCardSync({root, kind, now});
    assert.deepEqual(ids(await planCardSync({root, kind, now, args:['--mode=recent']})), [2, 3]);
    assert.deepEqual(ids(await planCardSync({root, kind, now, args:['--all']})), [1, 2, 3]);
    assert.deepEqual(ids(await planCardSync({root, kind, now, args:['--game=1']})), [1]);
    assert.deepEqual(ids(await planCardSync({root, kind, now, args:['--recent-days=1']})), [3]);
  });

  test(`${kind}: потерянная фотография вызывает обновление только затронутого матча`, async t => {
    const {root} = await fixture(t), {planCardSync} = await load();
    const file = `${folder}/1.json`, snapshot = JSON.parse(await readFile(path.join(root, file), 'utf8'));
    (kind === 'player' ? snapshot.teams : snapshot.stats.teams)[0].logo = 'assets/cards/teams/1.png';
    await json(root, file, snapshot);
    assert.deepEqual(ids(await planCardSync({root, kind, now})), [1]);
    await mkdir(path.join(root, 'assets/cards/teams'), {recursive:true});
    await writeFile(path.join(root, 'assets/cards/teams/1.png'), Buffer.alloc(150));
    assert.deepEqual(ids(await planCardSync({root, kind, now})), []);
  });
}

test('недавние матчи: граница 14 дней по Уфе, будущие даты не перепроверяются', async t => {
  const {root, entries} = await fixture(t), {planCardSync} = await load();
  const dates = ['2026-12-01', '2026-11-30', '2026-12-15'];
  for (const [i, entry] of entries.entries()) {
    entry.date = dates[i];
    for (const folder of ['games', 'cards', 'match-cards']) {
      const file = `${folder}/${entry.gameId}.json`;
      await json(root, file, {...JSON.parse(await readFile(path.join(root, file), 'utf8')), date:entry.date});
    }
  }
  await json(root, 'games/index.json', entries);
  assert.deepEqual(ids(await planCardSync({root, kind:'player', now, args:['--mode=recent']})), [1]);
});

test('оба реальных скрипта пропускают кэш без сетевых запросов, ошибка загрузки сохраняет старую инфографику', async t => {
  const {root} = await fixture(t);
  const {sync:players} = await import('../scripts/sync-player-cards.mjs');
  const {sync:matches} = await import('../scripts/sync-match-cards.mjs');
  const original = global.fetch;
  let requests = 0;
  global.fetch = async () => { requests++; throw Error('offline'); };
  try {
    await players({projectRoot:root, args:[]});
    await matches({projectRoot:root, args:[]});
    assert.equal(requests, 0);
    const before = await readFile(path.join(root, 'match-cards/1.json'), 'utf8');
    await assert.rejects(matches({projectRoot:root, args:['--game=1']}), /Не обновлена инфографика/);
    assert.equal(requests, 1);
    assert.equal(await readFile(path.join(root, 'match-cards/1.json'), 'utf8'), before);
  } finally { global.fetch = original; }
});

test('режимы командной строки проверяются, --refresh-media сохраняет прежний полный режим', async () => {
  const {syncOptions} = await load();
  assert.equal(syncOptions(['--refresh-media']).mode, 'all');
  for (const args of [['--all', '--recent-days=14'], ['--recent-days=14', '--all'], ['--recent-days=0'], ['--game=0'], ['--mode=invalid']]) {
    assert.throws(() => syncOptions(args));
  }
});
