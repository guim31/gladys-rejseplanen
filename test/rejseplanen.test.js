// -----------------------------------------------------------------------------
// The Rejseplanen client and the parsing of its answers, on the fixtures and
// on the error answers of the HAFAS ReST documentation: refused key (401/403,
// API_AUTH), quota (429, API_QUOTA), unknown stop (SVC_LOC), no result
// (SVC_NO_RESULT), timeouts, broken JSON. The key never leaves in a message.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFilters,
  fold,
  lineMatches,
  parseDepartures,
  parseDkTime,
  typeOf,
} from '../src/departures.js';
import { API_URL, Rejseplanen, asList, parseStopId } from '../src/rejseplanen.js';
import { FIXTURE_TIME, fixtureJson } from './helpers/world.js';

const KEY = 'my-private-key-42';
const answer = (body, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

function client(respond) {
  const calls = [];
  const api = new Rejseplanen({
    fetch: async (url, options) => {
      calls.push({ url, options });
      return respond(url);
    },
    accessId: () => KEY,
  });
  return { api, calls };
}

test('departureBoard: the stop, a one-hour window, JSON, the key as accessId', async () => {
  const { api, calls } = client(() => answer(fixtureJson('departures-8600617.json')));
  const raw = await api.departures('8600617');
  assert.equal(raw.length, 16);
  const url = new URL(calls[0].url);
  assert.equal(`${url.origin}${url.pathname}`, `${API_URL}/departureBoard`);
  assert.equal(url.searchParams.get('id'), '8600617');
  assert.equal(url.searchParams.get('duration'), '60');
  assert.equal(url.searchParams.get('format'), 'json');
  assert.equal(url.searchParams.get('accessId'), KEY);
  assert.ok(calls[0].options.signal, 'a timeout');
});

test('location.name: stops only, their number and product classes', async () => {
  const { api, calls } = client(() => answer(fixtureJson('location-roskilde.json')));
  const stops = await api.searchStops('Roskilde', 3);
  assert.deepEqual(stops[0], {
    id: '8600617',
    name: 'Roskilde St.',
    classes: [1, 2, 4, 8, 32, 64, 128],
  });
  assert.equal(stops.length, 3);
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get('input'), 'Roskilde');
  assert.equal(url.searchParams.get('type'), 'S');
  assert.equal(url.searchParams.get('maxNo'), '3');
});

test('errors: refused key, quota, unknown stop, each named without the key', async () => {
  const cases = [
    [answer({ errorCode: 'API_AUTH', errorText: `access denied for ${KEY}` }, 401), 'key', 401],
    [answer({ errorCode: 'API_AUTH', errorText: 'access denied' }, 403), 'key', 403],
    [answer({ errorCode: 'API_QUOTA', errorText: 'quota exceeded' }, 429), 'quota', 429],
    [answer('Too Many Requests', 429), 'quota', 429],
    // Some HAFAS servers answer 200 with the error in the body.
    [answer({ errorCode: 'API_QUOTA', errorText: 'quota exceeded' }), 'quota', 200],
    [answer({ errorCode: 'SVC_LOC', errorText: 'location missing' }, 400), 'stop', 400],
    [answer('<html>oops</html>', 502), undefined, 502],
  ];
  for (const [response, kind, status] of cases) {
    const { api } = client(() => response);
    await assert.rejects(api.departures('8600617'), (err) => {
      assert.equal(err.kind, kind, err.message);
      assert.equal(err.status, status);
      assert.match(err.message, /^www\.rejseplanen\.dk: /);
      assert.ok(!err.message.includes(KEY));
      return true;
    });
  }
});

test('no result is an empty board, not an error', async () => {
  const { api } = client(() => answer({ errorCode: 'SVC_NO_RESULT', errorText: 'no result' }, 400));
  assert.deepEqual(await api.departures('8600617'), []);
  const empty = client(() => answer(fixtureJson('departures-empty.json')));
  assert.deepEqual(await empty.api.departures('8600617'), []);
});

test('timeouts, a cut network and broken JSON', async () => {
  const timeout = client(() => {
    throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
  });
  await assert.rejects(timeout.api.departures('8600617'), /www\.rejseplanen\.dk: timeout/);
  const cut = client(() => {
    throw new Error(`connect ECONNREFUSED ${API_URL}?accessId=${KEY}`);
  });
  await assert.rejects(cut.api.departures('8600617'), (err) => {
    assert.equal(err.message, 'www.rejseplanen.dk: unreachable');
    return true;
  });
  const broken = client(() => answer('{"Departure": ['));
  await assert.rejects(broken.api.departures('8600617'), /invalid JSON/);
});

test('no key, or a stop that is not a number: no request at all', async () => {
  const calls = [];
  const api = new Rejseplanen({ fetch: async (url) => calls.push(url), accessId: () => '' });
  await assert.rejects(api.departures('8600617'), (err) => err.kind === 'key');
  const { api: keyed, calls: keyedCalls } = client(() => answer({}));
  await assert.rejects(keyed.departures('Nørreport'), (err) => err.kind === 'stop');
  assert.equal(calls.length + keyedCalls.length, 0);
  assert.equal(parseStopId(' 8600646 '), '8600646');
  assert.equal(parseStopId('6555'), '6555');
  assert.equal(parseStopId('86'), null);
  assert.deepEqual(asList(undefined), []);
  assert.deepEqual(asList({ a: 1 }), [{ a: 1 }]);
});

test('Danish times: summer and winter offsets, the night of the clock change', () => {
  assert.equal(parseDkTime('2025-05-23', '11:10:00'), Date.parse('2025-05-23T09:10:00Z'));
  assert.equal(parseDkTime('2025-12-06', '07:45:00'), Date.parse('2025-12-06T06:45:00Z'));
  assert.equal(parseDkTime('2025-12-06', '07:45'), Date.parse('2025-12-06T06:45:00Z'));
  // 30 March 2025: 02:00 → 03:00; 03:30 is summer time.
  assert.equal(parseDkTime('2025-03-30', '03:30:00'), Date.parse('2025-03-30T01:30:00Z'));
  assert.equal(parseDkTime('2025-03-30', '01:30:00'), Date.parse('2025-03-30T00:30:00Z'));
  assert.ok(Number.isNaN(parseDkTime('23.05.25', '11:10')));
});

test('the real Roskilde answer: delays, tracks, train names, local line', () => {
  const departures = parseDepartures(
    fixtureJson('departures-8600617.json').Departure,
    FIXTURE_TIME,
  );
  const [first] = departures;
  assert.equal(first.label, 'Re 54541');
  assert.equal(first.line, 'Re 54541');
  assert.equal(first.type, 'train');
  assert.equal(first.destination, 'Holbæk St.');
  assert.equal(first.delay, 2);
  assert.equal(first.platform, '1');
  assert.equal(first.realtime, true);
  const kalundborg = departures.find((d) => d.label === 'Re 51541');
  assert.equal(kalundborg.delay, 11);
  const local = departures.find((d) => d.label === 'Lokalbane 210R');
  assert.equal(local.line, '210R');
  assert.equal(local.platform, '7', 'rtTrack 7 rather than the planned track 6');
  // A timetable time only: no real time, no delay.
  const planned = departures.find((d) => d.label === 'Re 52522');
  assert.equal(planned.realtime, false);
  assert.equal(planned.delay, 0);
  // Departures gone more than a minute ago are dropped.
  const later = parseDepartures(
    fixtureJson('departures-8600617.json').Departure,
    FIXTURE_TIME + 15 * 60000,
  );
  assert.ok(later.every((d) => d.expected >= FIXTURE_TIME + 14 * 60000));
});

test('product classes, line matching and filters', () => {
  assert.deepEqual([1, 2, 4, 8].map(typeOf), ['train', 'train', 'train', 'train']);
  assert.equal(typeOf('16'), 's_tog');
  assert.equal(typeOf(1024), 'metro');
  assert.equal(typeOf(2048), 'light_rail');
  assert.deepEqual([32, 64, 128, 256].map(typeOf), ['bus', 'bus', 'bus', 'bus']);
  assert.equal(typeOf(512), 'ferry');
  assert.equal(typeOf(4096), 'other');
  const departures = parseDepartures(
    fixtureJson('departures-8600646.json').Departure,
    FIXTURE_TIME,
  );
  const bus = departures.find((d) => d.label === 'Bus 5C');
  assert.ok(lineMatches(bus, '5c'));
  assert.ok(lineMatches(bus, 'bus 5C'));
  assert.ok(!lineMatches(bus, '5'));
  const ic = { line: 'IC 50141', label: 'IC 50141' };
  assert.ok(lineMatches(ic, 'IC'), 'every IC train');
  assert.equal(applyFilters(departures, { types: ['metro'] }).length, 3);
  assert.equal(applyFilters(departures, { lines: ['A'], direction: 'hundige' }).length, 2);
  assert.equal(applyFilters(departures, { direction: 'LUFTHAVNEN' }).length, 3);
  const cancelled = departures.find((d) => d.label === 'S-tog B');
  assert.equal(cancelled.cancelled, true);
  assert.equal(fold('Nørre Æble Ålborg'), 'norre aeble aalborg');
});

test('an empty real-time track never hides the planned one; every departure of the window', async () => {
  const raw = structuredClone(fixtureJson('departures-8600617.json').Departure);
  raw[0].rtTrack = '';
  raw[0].rtPlatform = { type: 'PL', text: '' };
  assert.equal(parseDepartures(raw, FIXTURE_TIME)[0].platform, '1');
  const { api, calls } = client(() => answer({}));
  await api.departures('8600617', 720);
  assert.equal(new URL(calls[0].url).searchParams.get('maxJourneys'), '-1');
  assert.equal(new URL(calls[0].url).searchParams.get('duration'), '720');
});
