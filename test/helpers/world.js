// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake `fetch` answering like
// the Rejseplanen API 2.0 (HAFAS ReST JSON) from test/fixtures/rejseplanen, a
// manual clock, a temporary /data, and the integration wired on top through
// registerHandlers. Nothing touches the network.
//
// The fixtures: departures-8600617.json (Roskilde St.) and
// location-roskilde.json are real Rejseplanen answers (pyRejseplan test data,
// MIT, converted from XML to the JSON of the same API); departures-8600646.json
// (Nørreport St.: Metro, S-tog, buses) and location-norreport.json are built to
// the same shape. The fake server answers as the HAFAS documentation says: a
// missing or wrong accessId is a 401 API_AUTH, the quota a 429 API_QUOTA.
// -----------------------------------------------------------------------------

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { fold } from '../../src/departures.js';
import { API_URL } from '../../src/rejseplanen.js';
import { Store } from '../../src/store.js';

process.env.LOG_LEVEL ??= 'silent';
process.env.TZ = 'Europe/Copenhagen';

export const fixtureJson = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/rejseplanen/${name}`, import.meta.url), 'utf8'));

// 2025-05-23 11:12:50 in Copenhagen: when the Roskilde departures were read.
export const FIXTURE_TIME = Date.parse('2025-05-23T09:12:50Z');

export const TEST_KEY = 'test-access-id-0000';
export const ROSKILDE = '8600617'; // trains (IC, regional, local)
export const NORREPORT = '8600646'; // Metro, S-tog, buses

/** The recorded departures of each stop, a deep copy the test may change. */
export function recordedStops() {
  return {
    [ROSKILDE]: fixtureJson('departures-8600617.json'),
    [NORREPORT]: fixtureJson('departures-8600646.json'),
  };
}

/**
 * A fake `fetch` answering like Rejseplanen. `stops` holds the answer of each
 * stop (change it to stage a delay, a cancellation); `fail` makes every
 * request fail with an Error or an HTTP status. Every call is recorded in
 * `calls`.
 */
export function createFetch() {
  const network = { stops: recordedStops(), calls: [], fail: null };
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  network.fetch = async (url) => {
    network.calls.push({ url });
    if (network.fail instanceof Error) {
      throw network.fail;
    }
    if (typeof network.fail === 'number') {
      return json(
        fixtureJson(network.fail === 429 ? 'error-quota.json' : 'error-auth.json'),
        network.fail,
      );
    }
    const parsed = new URL(url);
    if (parsed.searchParams.get('accessId') !== TEST_KEY) {
      return json(fixtureJson('error-auth.json'), 401);
    }
    if (parsed.searchParams.get('format') !== 'json') {
      return new Response('<xml/>', { status: 200 });
    }
    if (url.startsWith(`${API_URL}/location.name?`)) {
      const input = fold(parsed.searchParams.get('input'));
      if (input.includes('roskilde')) {
        return json(fixtureJson('location-roskilde.json'));
      }
      if (input.includes('norreport')) {
        return json(fixtureJson('location-norreport.json'));
      }
      return json(fixtureJson('location-none.json'));
    }
    if (url.startsWith(`${API_URL}/departureBoard?`)) {
      const id = parsed.searchParams.get('id');
      const body = network.stops[id];
      if (!body) {
        return json({ errorCode: 'SVC_LOC', errorText: 'location missing or invalid' }, 400);
      }
      return json(structuredClone(body));
    }
    return new Response('not found', { status: 404 });
  };
  network.departureRequests = () =>
    network.calls.filter((call) => call.url.includes('/departureBoard?'));
  return network;
}

/** A manual clock. */
export function createClock(start = FIXTURE_TIME) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

/**
 * @param {object} [options]
 * @param {object} [options.config] raw integration config (the test key unless overridden)
 * @param {object} [options.network] from createFetch
 * @param {Array} [options.devices] devices already created in Gladys
 * @param {object} [options.saved] content of /data/watch.json before the start
 * @param {boolean} [options.connect]
 * @param {boolean} [options.timers]
 */
export async function createWorld({
  config = {},
  network = createFetch(),
  devices = [],
  saved,
  connect = true,
  timers = false,
  clock = createClock(),
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-rejseplanen-')),
} = {}) {
  const gladys = createFakeGladys({ config: { access_id: TEST_KEY, ...config }, devices });
  const store = new Store(dataDir);
  if (saved) {
    await store.save(saved);
    await store.flush();
  }
  const app = registerHandlers(gladys, {
    store,
    fetch: network.fetch,
    timers,
    now: clock.now,
    dataDir,
  });
  const world = {
    gladys,
    fake: gladys.fake,
    app,
    service: app.service,
    network,
    clock,
    store,
    dataDir,
  };
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

/** Run a configuration action; resolves with its message (multi-language). */
export async function action(world, key, fields = {}) {
  const ack = await world.fake.action(key, fields);
  if (!ack.success) {
    throw new Error(`action ${key} failed: ${JSON.stringify(ack.error)}`);
  }
  return ack.data.message;
}

/** Run an action expected to fail: resolves with its error (multi-language). */
export async function failedAction(world, key, fields = {}) {
  const ack = await world.fake.action(key, fields);
  if (ack.success !== false || typeof ack.error?.fr !== 'string' || !ack.error.fr) {
    throw new Error(`action ${key} did not fail with a message: ${JSON.stringify(ack)}`);
  }
  return ack.error;
}

/** The discovered device whose name contains `name`. */
export function discovered(world, name) {
  const device = world.fake.discoveredDevices.find((d) => d.name.includes(name));
  if (!device) {
    throw new Error(`no discovered device named ${name}`);
  }
  return device;
}

/** "Add to Gladys" on the discovered device named `name`; resolves with it. */
export async function create(world, name) {
  const device = discovered(world, name);
  await world.fake.deviceCreated(device);
  return device;
}

/** The last state published on a feature of a device. */
export const lastState = (world, device, key) =>
  world.fake.lastState(`${device.external_id}:${key}`);

/** Captures the log lines of the integration at `level` and above. */
export function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  const record = (...args) => {
    const text = args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' ');
    const match = /^\[[^\]]+\] \[(\w+)\]/.exec(text);
    lines.push({ level: match ? match[1].toLowerCase() : 'raw', text });
  };
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}
