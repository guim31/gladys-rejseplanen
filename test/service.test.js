// -----------------------------------------------------------------------------
// The integration end to end, against the SDK's fake Gladys and a fake
// Rejseplanen server (test/helpers/world.js): configuration actions,
// discovered devices, states, ticks and pauses, scene triggers, widget, scene
// action, persistence, refused key, quota, failures, logs.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { NO_DEPARTURE_MINUTES } from '../src/devices.js';
import {
  MAX_WATCHES,
  QUOTA_PAUSE_MINUTES,
  TICK_MS,
  TRIGGERS,
  parseLines,
  parseTypes,
} from '../src/service.js';
import {
  NORREPORT,
  ROSKILDE,
  TEST_KEY,
  action,
  captureLogs,
  create,
  createWorld,
  discovered,
  failedAction,
  fixtureJson,
  lastState,
} from './helpers/world.js';
import { stageEverything } from './helpers/scenario.js';

const fr = (message) => message.fr;
const minutes = (n) => n * 60000;

test('nothing watched: no request at all, the status says so', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.service.refresh();
  await world.service.tick();
  assert.equal(world.network.calls.length, 0);
  assert.deepEqual(world.fake.discoveredDevices, []);
  assert.match(fr(await action(world, 'status')), /Aucun arrêt suivi/);
});

test('no key: nothing is read, the status and the actions say what to do', async (t) => {
  const world = await createWorld({ config: { access_id: '' } });
  t.after(() => world.app.stop());
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /Saisissez votre clé API Rejseplanen/);
  const error = await failedAction(world, 'search_stops', { query: 'Nørreport' });
  assert.match(error.fr, /clé API Rejseplanen/);
  assert.match(error.es, /clave API/);
  assert.match(fr(await action(world, 'status')), /Saisissez votre clé API/);
  assert.equal(world.network.calls.length, 0);
});

test('a refused key: red action, connection status, no more reads until it changes', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  const stop = await create(world, 'Nørreport');
  await world.fake.configUpdated({ access_id: 'wrong-key' });
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /Rejseplanen refuse la clé API/);
  const error = await failedAction(world, 'search_stops', { query: 'Nørreport' });
  assert.match(error.fr, /refuse la clé API/);
  const calls = world.network.calls.length;
  world.clock.advance(minutes(20));
  await world.service.tick();
  await world.service.tick();
  assert.equal(world.network.calls.length, calls, 'no request with a refused key');
  // The countdowns go on from the last board: the 350S of 11:38 at 11:32:50.
  assert.equal(lastState(world, stop, 'next'), 5);
  // The right key again: read at once, connected.
  await world.fake.configUpdated({ access_id: TEST_KEY });
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.equal(world.network.calls.length, calls + 1);
});

test('the key never appears in a log line nor in an error message', async (t) => {
  const world = await createWorld({ config: { access_id: 'secret-key-1234' } });
  t.after(() => world.app.stop());
  const logs = captureLogs(t, 'debug');
  const error = await failedAction(world, 'search_stops', { query: 'Nørreport' });
  assert.ok(!JSON.stringify(error).includes('secret-key-1234'));
  assert.ok(!logs.some((line) => line.text.includes('secret-key-1234')));
});

test('search: by name, with numbers and transport types; failures in red', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const found = fr(await action(world, 'search_stops', { query: 'Nørreport' }));
  assert.match(found, /2 arrêt\(s\) trouvé\(s\)/);
  assert.match(found, /• Nørreport St\. · Train, S-tog, Métro \[8600646\]/);
  assert.match(found, /• Nørreport St\. \(Nørre Voldgade\) · Bus \[1550\]/);
  const roskilde = fr(await action(world, 'search_stops', { query: 'Roskilde' }));
  assert.match(roskilde, /8 arrêt\(s\)/, 'maxNo is honoured');
  const url = new URL(world.network.calls.at(-1).url);
  assert.equal(url.searchParams.get('type'), 'S');
  assert.equal(url.searchParams.get('format'), 'json');
  const none = await failedAction(world, 'search_stops', { query: 'Atlantis' });
  assert.match(none.fr, /Aucun arrêt ne correspond à « Atlantis »/);
  const empty = await failedAction(world, 'search_stops', { query: '  ' });
  assert.match(empty.en, /Type a stop name/);
});

test('add a stop: homonyms, number, unknown line or direction, filters, duplicates', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  // Four stops are called "Roskilde St." (the station and bus stops).
  const ambiguous = await failedAction(world, 'add_stop', { stop: 'Roskilde St.' });
  assert.match(ambiguous.fr, /Plusieurs arrêts correspondent/);
  assert.match(ambiguous.fr, /\[8600617\]/);
  assert.match(ambiguous.fr, /\[6555\]/);
  // By number: the name comes from the departures.
  assert.match(fr(await action(world, 'add_stop', { stop: ROSKILDE })), /^Roskilde St\. ajouté/);
  // By an unambiguous name.
  const added = fr(
    await action(world, 'add_stop', {
      stop: 'nørreport st.',
      lines: '5c, 350S',
      types: ['bus'],
    }),
  );
  assert.match(added, /^Nørreport St\. \(5C, 350S · Bus\) ajouté/);
  const unknownLine = await failedAction(world, 'add_stop', { stop: NORREPORT, lines: '5C, 99X' });
  assert.match(unknownLine.fr, /Ligne\(s\) absente\(s\) de cet arrêt dans les 12 heures : 99X/);
  assert.match(unknownLine.fr, /Lignes : 5C, 350S, A, B, C, M1, M2\./);
  // A line of another type than the one chosen.
  const wrongType = await failedAction(world, 'add_stop', {
    stop: NORREPORT,
    lines: 'M2',
    types: ['bus'],
  });
  assert.match(wrongType.en, /not served at this stop in the next 12 hours: M2/);
  const unknownDirection = await failedAction(world, 'add_stop', {
    stop: NORREPORT,
    types: ['metro'],
    direction: 'Odense',
  });
  assert.match(unknownDirection.fr, /Aucun départ vers « Odense »/);
  assert.match(unknownDirection.fr, /Lufthavnen St\. \(Metro\), Vanløse St\. \(Metro\)/);
  const again = await failedAction(world, 'add_stop', {
    stop: NORREPORT,
    lines: '350S, 5C',
    types: 'bus',
  });
  assert.match(again.fr, /déjà suivi avec ces filtres/);
  const unknown = await failedAction(world, 'add_stop', { stop: '1234567' });
  assert.match(unknown.fr, /Rejseplanen est injoignable|ne connaît aucun arrêt/);
  // The check reads 12 hours of departures.
  const check = world.network
    .departureRequests()
    .map((call) => new URL(call.url).searchParams.get('duration'));
  assert.ok(check.every((duration) => duration === '720'));
  // Nothing is read for the departures before a device is created.
  assert.equal(world.fake.discoveredDevices.length, 2);
});

test('lines and types typed in any form', () => {
  assert.deepEqual(parseLines('5c; 350s ,A,a'), ['5C', '350S', 'A']);
  assert.deepEqual(parseLines('Bus 5C, IC'), ['BUS 5C', 'IC']);
  assert.deepEqual(parseTypes(['metro', 'bus', 'rocket']), ['metro', 'bus']);
  assert.deepEqual(parseTypes('bus, train'), ['train', 'bus']);
  assert.deepEqual(parseTypes(undefined), []);
});

test('at most MAX_WATCHES stops', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const directions = ['Lufthavnen', 'Vanløse'];
  const lines = ['5C', '350S', 'A', 'B', 'C', 'M1', 'M2'];
  let count = 0;
  for (const line of lines) {
    await action(world, 'add_stop', { stop: NORREPORT, lines: line });
    count += 1;
  }
  for (const direction of directions) {
    await action(world, 'add_stop', { stop: NORREPORT, direction, types: ['metro'] });
    count += 1;
  }
  await action(world, 'add_stop', { stop: ROSKILDE });
  count += 1;
  assert.equal(count, MAX_WATCHES);
  const error = await failedAction(world, 'add_stop', { stop: NORREPORT });
  assert.match(error.fr, /Vous suivez déjà 10 arrêts/);
});

test('states at creation: whole stop, bus filter, metro direction', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await action(world, 'add_stop', { stop: NORREPORT, lines: '5C, 350S', types: ['bus'] });
  await action(world, 'add_stop', { stop: NORREPORT, direction: 'Lufthavnen', types: ['metro'] });
  await action(world, 'add_stop', { stop: ROSKILDE });
  const all = await create(world, 'Rejseplanen · Nørreport St.');
  assert.equal(all.name, 'Rejseplanen · Nørreport St.');
  assert.equal(lastState(world, all, 'next'), 1);
  assert.equal(lastState(world, all, 'following'), 2);
  assert.equal(lastState(world, all, 'delay'), 0);
  assert.equal(lastState(world, all, 'line'), 'Metro M2 → Lufthavnen St. (Metro)');
  assert.equal(lastState(world, all, 'platform'), 'Voie 2');
  assert.equal(lastState(world, all, 'cancelled'), 1);
  const bus = await create(world, 'Bus)');
  assert.equal(lastState(world, bus, 'next'), 5);
  assert.equal(lastState(world, bus, 'following'), 6);
  assert.equal(lastState(world, bus, 'line'), 'Bus 350S → Ballerup St.');
  assert.equal(lastState(world, bus, 'platform'), '—');
  assert.equal(lastState(world, bus, 'cancelled'), 0);
  const metro = await create(world, 'Lufthavnen');
  assert.equal(lastState(world, metro, 'next'), 1);
  assert.equal(lastState(world, metro, 'following'), 7);
  const roskilde = await create(world, 'Roskilde');
  // Re 54541, due 11:10, leaves at 11:12 (now 11:12:50): 0 min, 2 min late.
  assert.equal(lastState(world, roskilde, 'next'), 0);
  assert.equal(lastState(world, roskilde, 'delay'), 2);
  assert.equal(lastState(world, roskilde, 'line'), 'Re 54541 → Holbæk St.');
  assert.equal(lastState(world, roskilde, 'platform'), 'Voie 1');
  // One request per distinct stop: Nørreport once for its three watches.
  const before = world.network.departureRequests().length;
  world.clock.advance(minutes(5));
  await world.service.refresh();
  const reads = world.network.departureRequests().slice(before);
  assert.equal(reads.length, 2);
  assert.deepEqual(
    reads.map((call) => new URL(call.url).searchParams.get('duration')),
    ['60', '60'],
  );
});

test('between two reads, the countdowns go on without any request', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT, lines: '5C', types: ['bus'] });
  const stop = await create(world, 'Nørreport');
  assert.equal(lastState(world, stop, 'next'), 6);
  const before = world.network.calls.length;
  for (let tick = 0; tick < 8; tick += 1) {
    world.clock.advance(TICK_MS);
    await world.service.tick();
  }
  assert.equal(world.network.calls.length, before, 'four minutes: no read yet');
  assert.equal(lastState(world, stop, 'next'), 2);
  world.clock.advance(minutes(1));
  await world.service.tick();
  assert.equal(world.network.calls.length, before + 1, 'five minutes: the read is due');
});

test('the container reads on its own timer, without onPoll', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = await createWorld({ timers: true, config: { access_id: TEST_KEY } });
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  const stop = await create(world, 'Nørreport');
  const before = world.network.departureRequests().length;
  world.clock.advance(minutes(5));
  t.mock.timers.tick(TICK_MS);
  await new Promise((resolve) => setImmediate(resolve));
  await world.service.inflight;
  assert.equal(world.network.departureRequests().length, before + 1);
  // A poll right after a read does not read again.
  await world.fake.poll(discovered(world, 'Nørreport'));
  assert.equal(world.network.departureRequests().length, before + 1);
  assert.equal(lastState(world, stop, 'next'), 0);
});

test('nothing announced (night): maximum countdowns, reads paused 30 minutes', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  world.network.stops[NORREPORT] = fixtureJson('departures-empty.json');
  const stop = await create(world, 'Nørreport');
  assert.equal(lastState(world, stop, 'next'), NO_DEPARTURE_MINUTES);
  assert.equal(lastState(world, stop, 'following'), NO_DEPARTURE_MINUTES);
  assert.equal(lastState(world, stop, 'line'), 'Aucun départ annoncé');
  assert.equal(lastState(world, stop, 'platform'), '—');
  assert.match(
    fr(await action(world, 'status')),
    /Aucun départ proche : prochaine lecture à 11:42/,
  );
  const before = world.network.calls.length;
  for (let minute = 0; minute < 29; minute += 1) {
    world.clock.advance(minutes(1));
    await world.service.tick();
  }
  assert.equal(world.network.calls.length, before, 'paused');
  world.clock.advance(minutes(1));
  await world.service.tick();
  assert.equal(world.network.calls.length, before + 1, 'read again after 30 minutes');
});

test('a first departure far ahead: the reads wake 25 minutes before it', async (t) => {
  const world = await createWorld({ config: { access_id: TEST_KEY, refresh_interval: '60' } });
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT, lines: '350S' });
  const body = world.network.stops[NORREPORT];
  // Only the 350S of 11:38 is left in the hour: 25 minutes ahead, so not quiet.
  body.Departure = body.Departure.filter((d) => d.name === 'Bus 350S' && d.time === '11:38:00');
  body.Departure[0].time = '12:05:00';
  await create(world, 'Nørreport');
  const before = world.network.calls.length;
  // 12:05 - 25 min = 11:40: no read before.
  for (let minute = 0; minute < 26; minute += 1) {
    world.clock.advance(minutes(1));
    await world.service.tick();
  }
  assert.equal(world.network.calls.length, before);
  world.clock.advance(minutes(2));
  await world.service.tick();
  assert.equal(world.network.calls.length, before + 1);
});

test('triggers: silent first read, then once per departure and threshold', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const { device, events } = await stageEverything(world);
  const of = (key) => events.filter((event) => event.key === key);
  // Time to leave: S-tog A (11:26) at 12 then 10 minutes, during the ticks.
  const soonA = of(TRIGGERS.SOON).filter(
    (event) => event.data.line === 'A' && event.data.expected_time === '11:26',
  );
  // The S-tog A of 11:15, 2 minutes away at the first read: its 1-minute threshold.
  assert.ok(
    of(TRIGGERS.SOON).some((e) => e.data.expected_time === '11:15' && e.data.threshold === '1'),
  );
  assert.deepEqual(
    soonA.map((event) => event.data.threshold),
    ['12', '10'],
  );
  assert.equal(soonA[0].data.stop, device.external_id);
  assert.equal(soonA[0].data.line_name, 'S-tog A');
  assert.equal(soonA[0].data.type, 's_tog');
  assert.equal(soonA[0].data.platform, '1');
  assert.equal(soonA[0].data.expected_time, '11:26');
  assert.equal(soonA[0].data.scheduled_time, '11:25');
  assert.equal(soonA[0].data.delay_minutes, 1);
  // The bus 5C of 11:22, 12 minutes late at the read: each threshold once.
  const delayed = of(TRIGGERS.DELAYED);
  assert.deepEqual(
    delayed.map((event) => event.data.threshold),
    ['1', '2', '3', '5', '10'],
  );
  assert.equal(delayed[0].data.line, '5C');
  assert.equal(delayed[0].data.delay_minutes, 12);
  assert.equal(delayed[0].data.expected_time, '11:34');
  // The S-tog C cancelled; the S-tog B, cancelled at the first read, is not news.
  const cancelled = of(TRIGGERS.CANCELLED);
  assert.equal(cancelled.length, 1);
  assert.equal(cancelled[0].data.line_name, 'S-tog C');
  assert.equal(cancelled[0].data.destination, 'Klampenborg St.');
  // The same read again: nothing new.
  const count = world.fake.sceneEvents.length;
  world.clock.advance(minutes(5));
  await world.service.refresh();
  assert.equal(
    world.fake.sceneEvents.slice(count).filter((e) => e.key !== TRIGGERS.SOON).length,
    0,
  );
});

test('a restart does not announce the same cancellation again', async (t) => {
  const first = await createWorld();
  const { events } = await stageEverything(first);
  assert.equal(events.filter((e) => e.key === TRIGGERS.CANCELLED).length, 1);
  await first.app.stop();
  const network = first.network;
  const world = await createWorld({
    network,
    devices: first.fake.devices,
    dataDir: first.dataDir,
    clock: first.clock,
  });
  t.after(() => world.app.stop());
  world.clock.advance(minutes(5));
  await world.service.refresh();
  assert.equal(world.fake.sceneEvents.filter((e) => e.key === TRIGGERS.CANCELLED).length, 0);
});

test('quota reached (429): one warning, reads paused 15 minutes, then back', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  const stop = await create(world, 'Nørreport');
  const logs = captureLogs(t, 'warn');
  world.network.fail = 429;
  world.clock.advance(minutes(5));
  await world.service.tick();
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /Quota Rejseplanen atteint/);
  const calls = world.network.calls.length;
  for (let minute = 0; minute < QUOTA_PAUSE_MINUTES - 1; minute += 1) {
    world.clock.advance(minutes(1));
    await world.service.tick();
  }
  assert.equal(world.network.calls.length, calls, 'no request during the pause');
  assert.equal(logs.filter((line) => line.level === 'warn').length, 1);
  // The countdown goes on from the last board: the 350S of 11:38 at 11:31:50.
  assert.equal(lastState(world, stop, 'next'), 6);
  const error = await failedAction(world, 'search_stops', { query: 'Nørreport' });
  assert.match(error.fr, /Quota Rejseplanen atteint : aucune requête pendant 15 min/);
  world.network.fail = null;
  world.clock.advance(minutes(1));
  await world.service.tick();
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('network cut: one warning, the status, countdowns go on, then back', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT, lines: '5C' });
  const stop = await create(world, 'Nørreport');
  assert.equal(lastState(world, stop, 'next'), 6);
  const logs = captureLogs(t);
  world.network.fail = new Error('getaddrinfo EAI_AGAIN');
  world.clock.advance(minutes(5));
  await world.service.refresh();
  world.clock.advance(minutes(1));
  await world.service.refresh();
  assert.equal(logs.filter((line) => line.level === 'warn').length, 1);
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /Rejseplanen est injoignable/);
  // 11:12:50 + 6 min = 11:18:50: the 5C of 11:19 leaves in 0 min.
  assert.equal(lastState(world, stop, 'next'), 0);
  assert.match(
    fr(await action(world, 'status')),
    /Dernière erreur : www\.rejseplanen\.dk: unreachable/,
  );
  world.network.fail = null;
  await world.service.refresh();
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.ok(logs.some((line) => line.level === 'info' && /reachable again/.test(line.text)));
});

test('one stop failing keeps the others', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await action(world, 'add_stop', { stop: ROSKILDE });
  const norreport = await create(world, 'Nørreport');
  const roskilde = await create(world, 'Roskilde');
  delete world.network.stops[ROSKILDE];
  world.clock.advance(minutes(5));
  await world.service.refresh();
  assert.equal(world.fake.connectionStatus.connected, true);
  assert.equal(lastState(world, norreport, 'next'), 0);
  assert.equal(
    lastState(world, roskilde, 'next'),
    3,
    'aged from its last board: Re 52522 at 11:21',
  );
});

test('a normal read writes nothing at info level', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await create(world, 'Nørreport');
  const logs = captureLogs(t);
  for (let minute = 0; minute < 6; minute += 1) {
    world.clock.advance(minutes(1));
    await world.service.tick();
  }
  assert.deepEqual(logs, []);
});

test('the requests of the month are counted and kept in /data', async (t) => {
  const first = await createWorld();
  await action(first, 'search_stops', { query: 'Nørreport' });
  await action(first, 'add_stop', { stop: NORREPORT });
  await first.app.stop();
  const saved = JSON.parse(await readFile(join(first.dataDir, 'watch.json'), 'utf8'));
  assert.deepEqual(saved.usage, { month: '2025-05', count: 2 });
  const world = await createWorld({ dataDir: first.dataDir });
  t.after(() => world.app.stop());
  assert.match(fr(await action(world, 'status')), /Requêtes ce mois-ci : 2 \(quota gratuit/);
});

test('/data lost: the stops come back from the Gladys devices', async (t) => {
  const first = await createWorld();
  await action(first, 'add_stop', { stop: NORREPORT, lines: '5C', direction: 'Husum' });
  await create(first, 'Nørreport');
  await first.app.stop();
  await rm(join(first.dataDir, 'watch.json'));
  const world = await createWorld({ devices: first.fake.devices, dataDir: first.dataDir });
  t.after(() => world.app.stop());
  assert.equal(world.service.watches.length, 1);
  assert.deepEqual(world.service.watches[0], {
    id: NORREPORT,
    name: 'Nørreport St.',
    lines: ['5C'],
    direction: 'Husum',
    types: [],
  });
  assert.equal(lastState(world, first.fake.devices[0], 'next'), 6);
});

test('remove a stop by its name or number; it does not come back at the restart', async (t) => {
  const first = await createWorld();
  await action(first, 'add_stop', { stop: NORREPORT, lines: '5C', types: ['bus'] });
  await action(first, 'add_stop', { stop: ROSKILDE });
  await create(first, 'Nørreport');
  const unknown = await failedAction(first, 'remove_stop', { name: 'Odense St.' });
  assert.match(unknown.fr, /Aucun arrêt suivi ne correspond/);
  assert.match(
    fr(await action(first, 'remove_stop', { name: 'Nørreport St. (5C · Bus)' })),
    /n'est plus suivi/,
  );
  assert.match(fr(await action(first, 'remove_stop', { name: ROSKILDE })), /Roskilde St\./);
  assert.equal(first.service.watches.length, 0);
  await first.app.stop();
  const world = await createWorld({ devices: first.fake.devices, dataDir: first.dataDir });
  t.after(() => world.app.stop());
  assert.equal(world.service.watches.length, 0);
});

test('the status lists the stops, their devices and the last read', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await action(world, 'add_stop', { stop: ROSKILDE });
  await create(world, 'Nørreport');
  world.clock.advance(minutes(2));
  const status = await action(world, 'status');
  assert.match(status.fr, /Arrêts suivis : 2/);
  assert.match(status.fr, /• Nørreport St\. \[8600646\] — appareil créé/);
  assert.match(status.fr, /• Roskilde St\. \[8600617\] — appareil pas encore créé/);
  assert.match(status.fr, /il y a 2 min/);
  assert.match(status.de, /Verfolgte Haltestellen: 2/);
});

test('the widget: Gladys name, late and cancelled rows, settings to hide', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  const device = await create(world, 'Nørreport');
  world.gladys.devices.find((d) => d.external_id === device.external_id).name = 'Home station';
  const ack = await world.fake.widgetGet('departures', {
    settings: { stop: device.external_id },
    language: 'en',
  });
  const [heading, caption, status] = ack.data.content.components;
  assert.equal(heading.text, 'Home station');
  assert.equal(caption.text, 'Time · minutes · delay · track. Grey: timetable only.');
  assert.equal(status.items.length, 8);
  assert.deepEqual(status.items[0], {
    label: 'Metro M2 → Lufthavnen St. (Metro)',
    value: '11:14 · 1 min · 2',
    color: 'success',
  });
  assert.deepEqual(status.items[3], {
    label: 'S-tog B → Holte St.',
    value: '11:17 · Cancelled',
    color: 'danger',
  });
  assert.deepEqual(status.items[5], {
    label: 'Bus 5C → Husum Torv',
    value: '11:19 · 6 min · +4',
    color: 'warning',
  });
  assert.equal(status.items[6].color, 'neutral', 'timetable only');
  const hidden = await world.fake.widgetGet('departures', {
    settings: { stop: device.external_id, show_cancelled: false, show_legend: false },
    language: 'fr',
  });
  const components = hidden.data.content.components;
  assert.equal(components.length, 2);
  assert.ok(!components[1].items.some((item) => item.value.includes('Supprimé')));
  const none = await world.fake.widgetGet('departures', { settings: {}, language: 'de' });
  assert.equal(
    none.data.content.components[0].text,
    'Wähle eine Haltestelle in den Widget-Einstellungen.',
  );
  const gone = await world.fake.widgetGet('departures', {
    settings: { stop: 'ext:x' },
    language: 'es',
  });
  assert.equal(gone.data.content.components[0].text, 'Esta parada ya no se sigue.');
  // The widget never spends the quota: no request for a board already read.
  const calls = world.network.calls.length;
  world.clock.advance(minutes(3));
  await world.fake.widgetGet('departures', { settings: { stop: device.external_id } });
  assert.equal(world.network.calls.length, calls);
});

test('the scene action: sentence, line filter, nothing found, unknown stop', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  const device = await create(world, 'Nørreport');
  const result = await world.fake.sceneAction('get_next_departures', {
    stop: device.external_id,
    line: '5C',
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.data.outputs, {
    sentence:
      'Bus 5C vers Husum Torv à Nørreport St. : dans 6 et 9 min (4 min de retard). Bus 5C vers Lufthavnen à Nørreport St. : dans 16 min',
    stop_name: 'Nørreport St.',
    line: '5C',
    destination: 'Husum Torv',
    minutes: 6,
    following_minutes: 9,
    delay_minutes: 4,
    expected_time: '11:19',
    platform: '',
    realtime: 1,
    cancelled: 0,
  });
  const train = await world.fake.sceneAction('get_next_departures', {
    stop: device.external_id,
    line: 'S-tog B',
  });
  assert.equal(train.data.outputs.minutes, NO_DEPARTURE_MINUTES);
  assert.equal(train.data.outputs.cancelled, 1);
  assert.equal(train.data.outputs.sentence, 'Nørreport St. : aucun départ annoncé.');
  const gone = await world.fake.sceneAction('get_next_departures', { stop: 'ext:x' });
  assert.equal(gone.success, false);
  assert.equal(gone.error.fr, "Cet arrêt n'est plus suivi.");
});

test('a language change renames the devices and the names offered to new ones', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT, types: ['metro', 'bus'] });
  assert.equal(world.fake.discoveredDevices[0].name, 'Rejseplanen · Nørreport St. (Métro, Bus)');
  await world.service.reconfigure({ ...world.service.config, language: 'de' });
  assert.equal(world.fake.discoveredDevices[0].name, 'Rejseplanen · Nørreport St. (Metro, Bus)');
  assert.equal(world.fake.discoveredDevices[0].features[0].name, 'Nächste Abfahrt');
});

test('a quota pause holds for a new device, a Gladys restart and the widget', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await action(world, 'add_stop', { stop: ROSKILDE });
  await create(world, 'Nørreport');
  world.network.fail = 429;
  world.clock.advance(minutes(5));
  await world.service.tick();
  const calls = world.network.calls.length;
  const roskilde = await create(world, 'Roskilde');
  await world.service.resync(world.service.config);
  await world.fake.widgetGet('departures', { settings: { stop: roskilde.external_id } });
  assert.equal(world.network.calls.length, calls, 'no request during the quota pause');
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /quota reached/);
});

test('a Gladys restart republishes from the boards, without a read', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await create(world, 'Nørreport');
  const calls = world.network.calls.length;
  await world.service.resync(world.service.config);
  await world.service.resync(world.service.config);
  assert.equal(world.network.calls.length, calls);
});

test('devices created together share one more read', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await action(world, 'add_stop', { stop: NORREPORT, lines: '5C' });
  await action(world, 'add_stop', { stop: NORREPORT, lines: 'A' });
  const before = world.network.departureRequests().length;
  await Promise.all(world.fake.discoveredDevices.map((device) => world.fake.deviceCreated(device)));
  assert.ok(world.network.departureRequests().length - before <= 2);
});

test('a stop failing alone is said once, and is tried again at the interval', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await action(world, 'add_stop', { stop: NORREPORT });
  await action(world, 'add_stop', { stop: ROSKILDE });
  delete world.network.stops[ROSKILDE];
  world.network.stops[NORREPORT] = fixtureJson('departures-empty.json');
  const logs = captureLogs(t, 'warn');
  await create(world, 'Nørreport');
  await create(world, 'Roskilde');
  assert.equal(logs.filter((line) => /stop 8600617/.test(line.text)).length, 1);
  // Roskilde never read: no 30-minute quiet pause.
  assert.ok(world.service.nextReadAt - world.clock.now() <= 5 * 60000);
});
