// -----------------------------------------------------------------------------
// The Rejseplanen service: the watched stops (configuration actions, /data),
// their devices, the timers, the states and the scene triggers.
//
// Quota first: Rejseplanen gives a private key 50,000 requests a month. So:
// - one departures request per distinct stop and read (two watches of the same
//   stop share it), only for the devices created in Gladys;
// - a read every `refresh_interval`; in between, a tick every 30 s ages the
//   last board (countdowns from the expected times) and fires the "time to
//   leave" trigger, without any request;
// - when no watched stop has a departure in the next 30 minutes (the night,
//   a quiet line), the reads pause until 25 minutes before the first one, or
//   for 30 minutes when nothing at all is announced in the hour read;
// - a quota answer (429) pauses the reads 15 minutes; a refused key stops
//   them until the configuration changes.
//
// Triggers fire once per departure (and per threshold), never at the first
// read of a stop: what was already there when the integration started is not
// news. Cancellations already announced are kept in /data, so a restart does
// not announce them again; the "leave now" and delay thresholds are kept in
// memory only (a departure lives an hour or two, and /data is often an SD
// card).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import {
  TYPES,
  aged,
  applyFilters,
  clockTime,
  fold,
  lineMatches,
  parseDepartures,
  running,
  typeOf,
} from './departures.js';
import {
  STOP_TYPE,
  buildStopDevice,
  clip,
  sortTypes,
  stopStates,
  watchKey,
  watchName,
} from './devices.js';
import { ActionFailure } from './errors.js';
import { TEXT, say, sayAll, typeName } from './messages.js';
import { CHECK_WINDOW_MINUTES, Rejseplanen, parseStopId } from './rejseplanen.js';

const logger = createLogger({ name: 'rejseplanen' });

export const TRIGGERS = {
  SOON: 'departure_soon',
  DELAYED: 'departure_delayed',
  CANCELLED: 'departure_cancelled',
};
// Options of the threshold filters of the triggers (manifest `scene_triggers`).
// Few values: every one reached is an event, and the core takes 300 a minute.
export const SOON_MINUTES = [1, 2, 3, 5, 7, 10, 12, 15, 20];
export const DELAY_MINUTES = [1, 2, 3, 5, 10, 15, 20, 30, 60];
// Watched stops at most: each distinct stop is one request per read.
export const MAX_WATCHES = 10;
// Between two ticks (countdowns, "time to leave"): no request.
export const TICK_MS = 30 * 1000;
// Quiet stops: no departure in this many minutes pauses the reads...
export const QUIET_MINUTES = 30;
// ...until this long before the first departure announced...
export const WAKE_BEFORE_MINUTES = 25;
// ...or this long when nothing at all is announced in the hour read.
export const EMPTY_PAUSE_MINUTES = 30;
// After a quota answer (429), before trying again.
export const QUOTA_PAUSE_MINUTES = 15;
const SEARCH_RESULTS = 8;
const LANGS = ['en', 'fr', 'de', 'es'];
// A value that does not change is published again this often, so that Gladys
// does not show it as stale ("no recent value" after 48 h).
const HEARTBEAT_MS = 6 * 3600 * 1000;
// Announced cancellations are forgotten two days after they were last seen;
// their "last seen" is written at most hourly.
const MEMORY_MS = 48 * 3600 * 1000;
const SEEN_WRITE_MS = 3600 * 1000;
// "Time to leave" and delay thresholds of a departure, kept in memory this
// long after its aimed time.
const JOURNEY_MEMORY_MS = 2 * 3600 * 1000;
// Scene events sent per minute at most: the core refuses more than 300.
const EVENTS_PER_MINUTE = 200;
// The request counter of the month is written to /data every this many requests.
const USAGE_WRITE_EVERY = 25;

const each = (fn) => Object.fromEntries(LANGS.map((lang) => [lang, fn(lang)]));

/** "5C, A ; m2" → ["5C", "A", "M2"]: sorted, so the order typed does not matter. */
export function parseLines(text) {
  return [
    ...new Set(
      String(text ?? '')
        .split(/[,;]+/)
        .map((line) => line.replace(/\s+/g, ' ').trim().toUpperCase())
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** The transport types of a field: an array (multi_select) or a text "bus, metro". */
export function parseTypes(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[\s,;]+/);
  return sortTypes(list.map((item) => String(item).trim().toLowerCase()));
}

const monthFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Copenhagen',
  year: 'numeric',
  month: '2-digit',
});
/** "2026-12" in Danish time: the month of the request counter. */
const monthOf = (ms) => monthFormat.format(new Date(ms)).slice(0, 7);

export class RejseplanenService {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the fake one)
   * @param {object} options.store Store (src/store.js)
   * @param {typeof fetch} [options.fetch]
   * @param {() => number} [options.now]
   * @param {boolean} [options.timers] false in the tests: refresh and tick by hand
   */
  constructor({ gladys, store, fetch, now = Date.now, timers = true }) {
    this.gladys = gladys;
    this.store = store;
    this.now = now;
    this.timers = timers;
    this.config = { language: 'fr', refreshSeconds: 300, accessId: '' };
    this.api = new Rejseplanen({ fetch, accessId: () => this.config.accessId });
    this.api.onRequest = () => this.countRequest();
    this.watches = [];
    this.removed = [];
    this.memory = { announced: {}, checked: [] };
    this.usage = { month: monthOf(now()), count: 0 };
    // watchKey → { departures, at }
    this.boards = new Map();
    // watchKey → Map(departure key → { aimed, handled }), in memory only.
    this.soonDone = new Map();
    this.delayDone = new Map();
    this.checkedNow = new Set();
    this.refreshedAt = 0;
    this.attemptedAt = 0;
    // When the next read is due; a pause (quiet stops, quota) moves it.
    this.nextReadAt = 0;
    this.pause = null; // 'quiet' | 'quota' | null
    this.lastError = null;
    this.lastErrorKind = null;
    // Stops failing while others answer: said once per streak.
    this.failingStops = new Set();
    this.inflight = null;
    this.queued = null;
    this.timer = null;
  }

  // --- Lifecycle ---------------------------------------------------------------

  async start(config) {
    this.config = config;
    const saved = await this.store.load();
    this.watches = Array.isArray(saved.watches)
      ? saved.watches
          .filter((w) => parseStopId(w?.id) !== null)
          .map((w) => ({
            id: String(w.id),
            name: String(w.name ?? w.id),
            lines: parseLines((w.lines ?? []).join(',')),
            direction: String(w.direction ?? ''),
            types: parseTypes(w.types),
          }))
      : [];
    this.memory = {
      announced: saved.announced && typeof saved.announced === 'object' ? saved.announced : {},
      checked: Array.isArray(saved.checked) ? saved.checked : [],
    };
    if (saved.usage?.month === monthOf(this.now()) && Number.isInteger(saved.usage.count)) {
      this.usage = { month: saved.usage.month, count: saved.usage.count };
    }
    this.removed = Array.isArray(saved.removed) ? saved.removed : [];
    await this.restoreFromDevices();
    await this.publishDiscovered();
    await this.updateConnectionStatus();
    this.startTimer();
    // A failure here is not an initialization failure: the timer goes on.
    await this.refresh().catch((err) => logger.error('First refresh failed', err));
  }

  async resync(config) {
    this.config = config;
    await this.publishDiscovered();
    await this.updateConnectionStatus();
    // Gladys restarted: everything published again from the boards; a read
    // only for the stops never read (a restart loop must not spend the quota).
    const unread = this.createdWatches().some((watch) => !this.boards.has(watchKey(watch)));
    if (unread) {
      await this.refresh({ republish: true });
    } else {
      await this.publishAll({ force: true });
    }
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    if (previous.accessId !== config.accessId) {
      // A new key: the pause and the error of the old one no longer hold.
      this.lastError = null;
      this.lastErrorKind = null;
      this.pause = null;
      this.nextReadAt = 0;
      logger.info(config.accessId ? 'Rejseplanen key changed' : 'Rejseplanen key removed');
      await this.updateConnectionStatus();
      await this.refresh({ republish: true });
    } else if (previous.refreshSeconds !== config.refreshSeconds && !this.pause) {
      this.nextReadAt = this.refreshedAt + config.refreshSeconds * 1000;
    }
    if (previous.language !== config.language) {
      // The device names follow the language; the feature names stay as they
      // were created (frozen by the core).
      await this.publishDiscovered();
      await this.publishAll({ force: true });
    }
  }

  startTimer() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.timers) {
      this.timer = setInterval(() => {
        this.tick().catch((err) => logger.error('Tick failed', err));
      }, TICK_MS);
      this.timer.unref?.();
    }
  }

  async stop() {
    clearInterval(this.timer);
    this.timer = null;
    await this.inflight?.catch(() => {});
    await this.save();
    await this.store.flush();
  }

  save() {
    return this.store.save({
      watches: this.watches,
      announced: this.memory.announced,
      checked: this.memory.checked,
      usage: this.usage,
      removed: this.removed,
    });
  }

  countRequest() {
    const month = monthOf(this.now());
    if (this.usage.month !== month) {
      this.usage = { month, count: 0 };
    }
    this.usage.count += 1;
    if (this.usage.count % USAGE_WRITE_EVERY === 0) {
      this.save();
    }
  }

  async updateConnectionStatus() {
    if (!this.config.accessId) {
      await this.gladys.setConnectionStatus(false, sayAll(TEXT, 'keyMissing')).catch(() => {});
      return;
    }
    let message = null;
    if (this.lastErrorKind === 'key') {
      message = sayAll(TEXT, 'keyRefused');
    } else if (this.pause === 'quota' && this.now() < this.nextReadAt) {
      message = sayAll(TEXT, 'quota', { minutes: QUOTA_PAUSE_MINUTES });
    }
    await (
      message
        ? this.gladys.setConnectionStatus(false, message)
        : this.gladys.setConnectionStatus(true)
    ).catch(() => {});
  }

  // --- Devices ----------------------------------------------------------------

  deviceId(watch) {
    return this.gladys.externalIds(STOP_TYPE, watchKey(watch)).device;
  }

  isCreated(externalId) {
    return (this.gladys.devices ?? []).some((device) => device.external_id === externalId);
  }

  watchOfDevice(externalId) {
    return this.watches.find((watch) => this.deviceId(watch) === externalId) ?? null;
  }

  createdWatches() {
    return this.watches.filter((watch) => this.isCreated(this.deviceId(watch)));
  }

  /** The watches of the devices created in Gladys but missing from /data. */
  async restoreFromDevices() {
    let devices;
    try {
      devices = await this.gladys.getDevices();
    } catch (err) {
      logger.warn(`Cannot read the devices of the integration: ${err.message}`);
      return;
    }
    const param = (device, name) => device.params?.find((p) => p.name === name)?.value ?? '';
    let changed = false;
    for (const device of devices ?? []) {
      const id = parseStopId(param(device, 'stop_id'));
      if (id === null) {
        continue;
      }
      const watch = {
        id,
        name: param(device, 'stop_name') || id,
        lines: parseLines(param(device, 'lines')),
        direction: param(device, 'direction'),
        types: parseTypes(param(device, 'types')),
      };
      // A stop removed by the user keeps its device until deleted: not restored.
      if (
        !this.removed.includes(watchKey(watch)) &&
        !this.watches.some((known) => watchKey(known) === watchKey(watch))
      ) {
        this.watches.push(watch);
        changed = true;
      }
    }
    if (changed) {
      logger.info(`${this.watches.length} stop(s) restored from the Gladys devices`);
      await this.save();
    }
  }

  async publishDiscovered() {
    try {
      await this.gladys.publishDiscoveredDevices(
        this.watches.map((watch) => buildStopDevice(this.gladys, watch, this.config.language)),
      );
    } catch (err) {
      logger.warn(`Cannot publish the discovered devices: ${err.message}`);
    }
  }

  async onDeviceCreated(device) {
    const watch = this.watchOfDevice(device?.external_id);
    if (!watch) {
      return;
    }
    // A state published before the device existed was dropped by the core:
    // everything again (a read when this stop was never read), then the widget.
    if (this.boards.has(watchKey(watch))) {
      await this.publishAll({ force: true });
    } else {
      await this.refresh({ republish: true, force: true });
    }
    this.gladys.requestWidgetRefresh?.('departures');
  }

  // --- Refresh ----------------------------------------------------------------

  /** Polling fallback: Gladys does not poll these devices, but if it did. */
  poll() {
    return this.tick();
  }

  /** Every TICK_MS: a read when due, else the boards aged and the countdowns published. */
  async tick() {
    if (this.inflight) {
      return;
    }
    if (this.config.accessId && this.lastErrorKind !== 'key' && this.now() >= this.nextReadAt) {
      await this.refresh();
      return;
    }
    const events = [];
    for (const watch of this.createdWatches()) {
      const board = this.boards.get(watchKey(watch));
      if (board) {
        events.push(...this.detectSoon(watch, aged(board.departures, this.now())));
      }
    }
    await this.publishAll();
    for (const { key, data } of events) {
      await this.fire(key, data);
    }
  }

  refresh(options = {}) {
    if (this.inflight) {
      // A read in progress may predate a device just created: one more read
      // after it, shared by every caller arriving meanwhile ("Add all" on ten
      // devices reads twice, not ten times).
      this.queuedRepublish ||= Boolean(options.republish);
      this.queuedForce ||= Boolean(options.force);
      this.queued ??= this.inflight.then(() => {
        const next = { republish: this.queuedRepublish, force: this.queuedForce };
        this.queued = null;
        this.queuedRepublish = false;
        this.queuedForce = false;
        return this.refresh(next);
      });
      return this.queued;
    }
    this.inflight = this.doRefresh(options).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  async doRefresh({ republish = false, force = false } = {}) {
    const watches = this.createdWatches();
    if (watches.length === 0 || !this.config.accessId) {
      return;
    }
    if (this.lastErrorKind === 'key' && !force) {
      return;
    }
    const now = this.now();
    if (this.quotaPaused(now)) {
      // No request during a quota pause, even for a device just created.
      await this.publishAll({ force: republish });
      return;
    }
    this.attemptedAt = now;
    // One request per distinct stop, one after the other.
    const stops = [...new Set(watches.map((watch) => watch.id))];
    const results = new Map();
    const failed = new Map();
    let lastError = null;
    for (const id of stops) {
      try {
        results.set(id, await this.api.departures(id));
      } catch (err) {
        lastError = err;
        failed.set(id, err);
        // A refused key or the quota fails every stop: no more requests.
        if (err.kind === 'key' || err.kind === 'quota') {
          break;
        }
      }
    }
    const stopped = lastError?.kind === 'key' || lastError?.kind === 'quota';
    if (results.size === 0 || stopped) {
      // Every stop failed, or the key or the quota stopped the read midway.
      await this.readFailed(lastError, now);
      if (results.size === 0) {
        // The countdowns go on from the last expected times.
        await this.publishAll();
        return;
      }
    } else if (this.lastError) {
      logger.info('Rejseplanen reachable again');
      this.lastError = null;
      this.lastErrorKind = null;
      await this.gladys.setConnectionStatus(true).catch(() => {});
    }
    // A stop failing while others answer: said once per streak.
    for (const id of stops) {
      const err = failed.get(id);
      if (err && !stopped && !this.failingStops.has(id)) {
        this.failingStops.add(id);
        logger.warn(`Cannot read the departures of stop ${id}: ${err.message}`);
      } else if (results.has(id) && this.failingStops.delete(id)) {
        logger.info(`Departures of stop ${id} read again`);
      }
    }
    this.refreshedAt = now;
    const events = [];
    let memoryChanged = false;
    for (const watch of watches) {
      const raw = results.get(watch.id);
      if (!raw || !this.watches.includes(watch)) {
        // This stop only failed (or was removed meanwhile): its last board ages on.
        continue;
      }
      const departures = applyFilters(parseDepartures(raw, now), watch);
      this.boards.set(watchKey(watch), { departures, at: now });
      const found = this.detect(watch, departures, now);
      events.push(...found.events);
      memoryChanged ||= found.memoryChanged;
    }
    if (!this.quotaPaused(now) && this.lastErrorKind !== 'key') {
      this.scheduleNextRead(watches, now);
    }
    memoryChanged = this.pruneMemory(now) || memoryChanged;
    if (memoryChanged) {
      await this.save();
    }
    await this.publishAll({ force: republish });
    for (const { key, data } of events) {
      await this.fire(key, data);
    }
  }

  quotaPaused(now = this.now()) {
    return this.pause === 'quota' && now < this.nextReadAt;
  }

  /** Every stop failed: said once per streak, and a pause when the quota is reached. */
  async readFailed(err, now) {
    const kind = err?.kind ?? null;
    const message = err?.message ?? 'unknown error';
    if (kind === 'quota') {
      this.pause = 'quota';
      this.nextReadAt = now + QUOTA_PAUSE_MINUTES * 60000;
    } else {
      this.nextReadAt = now + this.config.refreshSeconds * 1000;
    }
    if (this.lastError !== message) {
      logger.warn(`Cannot read Rejseplanen: ${message}`);
      let text = sayAll(TEXT, 'serviceDown', { error: message });
      if (kind === 'key') {
        text = sayAll(TEXT, 'keyRefused');
      } else if (kind === 'quota') {
        text = sayAll(TEXT, 'quota', { minutes: QUOTA_PAUSE_MINUTES });
      }
      await this.gladys.setConnectionStatus(false, text).catch(() => {});
    }
    this.lastError = message;
    this.lastErrorKind = kind;
  }

  /** The next read: the interval, or later when every watched stop is quiet. */
  scheduleNextRead(watches, now) {
    const interval = this.config.refreshSeconds * 1000;
    const firsts = watches
      .map((watch) => running(this.boards.get(watchKey(watch))?.departures ?? [])[0])
      .filter(Boolean)
      .map((departure) => departure.expected);
    const first = firsts.length > 0 ? Math.min(...firsts) : null;
    // A stop never read (it failed): no quiet pause, it is tried again soon.
    const unread = watches.some((watch) => !this.boards.has(watchKey(watch)));
    let next = now + interval;
    let pause = null;
    if (unread) {
      // next stays at the interval
    } else if (first === null) {
      pause = 'quiet';
      next = Math.max(next, now + EMPTY_PAUSE_MINUTES * 60000);
    } else if (first - now > QUIET_MINUTES * 60000) {
      pause = 'quiet';
      next = Math.max(next, first - WAKE_BEFORE_MINUTES * 60000);
    }
    if (pause && !this.pause) {
      logger.debug(`No departure soon: next read at ${clockTime(next)}`);
    }
    this.pause = pause;
    this.nextReadAt = next;
  }

  async publishAll({ force = false } = {}) {
    const states = [];
    for (const watch of this.createdWatches()) {
      const board = this.boards.get(watchKey(watch));
      if (board) {
        states.push(
          ...stopStates(
            this.gladys,
            watch,
            aged(board.departures, this.now()),
            this.config.language,
          ),
        );
      }
    }
    if (states.length === 0) {
      return;
    }
    if (force) {
      this.gladys.forgetPublishedStates?.();
    }
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      if (this.publishFailed) {
        this.publishFailed = false;
        logger.info('States published again');
      }
    } catch (err) {
      // Gladys restarting: said once, the next tick sends them again.
      if (!this.publishFailed) {
        logger.warn(`Cannot publish ${states.length} state(s): ${err.message}`);
      }
      this.publishFailed = true;
    }
  }

  // --- Scene triggers ----------------------------------------------------------

  eventData(watch, departure) {
    return {
      stop: this.deviceId(watch),
      stop_name: watch.name,
      line: departure.line,
      line_name: departure.label,
      type: departure.type,
      destination: departure.destination,
      platform: departure.platform,
      scheduled_time: clockTime(departure.aimed),
      expected_time: clockTime(departure.expected),
      minutes: departure.minutes,
      delay_minutes: departure.delay,
    };
  }

  /**
   * "Time to leave": each threshold once per departure, when its countdown
   * reaches it. A departure first seen inside a threshold does not fire it,
   * nor a threshold crossed more than a minute before it is noticed.
   */
  detectSoon(watch, departures) {
    const key = watchKey(watch);
    const soon = this.soonDone.get(key) ?? new Map();
    this.soonDone.set(key, soon);
    const events = [];
    for (const departure of running(departures)) {
      const seen = soon.get(departure.key);
      if (!seen) {
        soon.set(departure.key, {
          aimed: departure.aimed,
          handled: new Set(SOON_MINUTES.filter((minutes) => departure.minutes <= minutes)),
        });
        continue;
      }
      for (const threshold of SOON_MINUTES) {
        if (departure.minutes <= threshold && !seen.handled.has(threshold)) {
          seen.handled.add(threshold);
          if (departure.minutes >= threshold - 1) {
            events.push({
              key: TRIGGERS.SOON,
              data: { ...this.eventData(watch, departure), threshold: String(threshold) },
            });
          }
        }
      }
    }
    return events;
  }

  /** The scene events of a fresh read of a watch. */
  detect(watch, departures, now) {
    const key = watchKey(watch);
    const events = [];
    let memoryChanged = false;
    // First read in this process: what is there is not news (RAM memories).
    const firstNow = !this.checkedNow.has(key);
    this.checkedNow.add(key);
    // First read ever (persisted memories).
    const firstEver = !this.memory.checked.includes(key);
    if (firstEver) {
      this.memory.checked.push(key);
      memoryChanged = true;
    }
    const delays = this.delayDone.get(key) ?? new Map();
    this.delayDone.set(key, delays);
    for (const departure of departures) {
      if (departure.cancelled) {
        const memo = this.remember(`${key}|cancel|${departure.key}`, now);
        memoryChanged ||= memo.changed;
        if (memo.fresh && !firstEver) {
          events.push({ key: TRIGGERS.CANCELLED, data: this.eventData(watch, departure) });
        }
        continue;
      }
      // Delay: each threshold once per departure.
      const reached = delays.get(departure.key) ?? { aimed: departure.aimed, handled: new Set() };
      for (const threshold of DELAY_MINUTES) {
        if (departure.delay >= threshold && !reached.handled.has(threshold)) {
          reached.handled.add(threshold);
          if (!firstNow) {
            events.push({
              key: TRIGGERS.DELAYED,
              data: { ...this.eventData(watch, departure), threshold: String(threshold) },
            });
          }
        }
      }
      delays.set(departure.key, reached);
    }
    events.push(...this.detectSoon(watch, departures));
    for (const map of [this.soonDone.get(key), delays]) {
      for (const [journey, entry] of map) {
        if (now - entry.aimed > JOURNEY_MEMORY_MS) {
          map.delete(journey);
        }
      }
    }
    return { events, memoryChanged };
  }

  /** Records a persisted memory key: `fresh` when new, `changed` when /data must be written. */
  remember(memoryKey, now) {
    const seen = this.memory.announced[memoryKey];
    if (seen === undefined || now - seen > SEEN_WRITE_MS) {
      this.memory.announced[memoryKey] = now;
      return { fresh: seen === undefined, changed: true };
    }
    return { fresh: false, changed: false };
  }

  pruneMemory(now) {
    let changed = false;
    for (const [memoryKey, seen] of Object.entries(this.memory.announced)) {
      if (now - seen > MEMORY_MS) {
        delete this.memory.announced[memoryKey];
        changed = true;
      }
    }
    return changed;
  }

  async fire(key, data) {
    const minute = Math.floor(this.now() / 60000);
    if (this.eventMinute !== minute) {
      this.eventMinute = minute;
      this.eventCount = 0;
    }
    this.eventCount += 1;
    if (this.eventCount > EVENTS_PER_MINUTE) {
      logger.debug(`Too many scene events this minute, ${key} dropped`);
      return;
    }
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.fireFailed = false;
    } catch (err) {
      // A 429 or Gladys restarting: said once per streak.
      if (!this.fireFailed) {
        logger.warn(`Cannot fire the ${key} trigger: ${err.message}`);
      }
      this.fireFailed = true;
    }
  }

  // --- Readings for the widget and the scene action ----------------------------

  /**
   * The watch and departures of a device. Read only when the stop was never
   * read (a scene action right after the start): an aged board is served as
   * is, so a widget or a scene never spends the quota.
   */
  async boardOf(externalId) {
    const watch = this.watchOfDevice(externalId);
    if (!watch) {
      return null;
    }
    let board = this.boards.get(watchKey(watch));
    if (
      !board &&
      this.isCreated(externalId) &&
      !this.quotaPaused() &&
      !(this.now() - this.attemptedAt < this.config.refreshSeconds * 1000)
    ) {
      await this.refresh();
      board = this.boards.get(watchKey(watch));
    }
    return { watch, departures: board ? aged(board.departures, this.now()) : null };
  }

  // --- Configuration actions -------------------------------------------------
  //
  // Gladys shows in green what an action returns and in red what it throws:
  // every failure throws an ActionFailure with the four-language message.

  fail(key, params) {
    return new ActionFailure(sayAll(TEXT, key, params));
  }

  async call(fn) {
    if (!this.config.accessId) {
      throw this.fail('keyMissing');
    }
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ActionFailure) {
        throw err;
      }
      if (err.kind === 'key') {
        throw this.fail('keyRefused');
      }
      if (err.kind === 'quota') {
        throw this.fail('quota', { minutes: QUOTA_PAUSE_MINUTES });
      }
      throw this.fail('serviceDown', { error: err.message });
    }
  }

  /** "Roskilde St. · Train, Bus [8600617]". */
  stopLabel(stop, language) {
    const types = sortTypes(stop.classes.map(typeOf)).map((type) => typeName(type, language));
    return `${stop.name}${types.length > 0 ? ` · ${types.join(', ')}` : ''} [${stop.id}]`;
  }

  async searchStops({ query } = {}) {
    const text = String(query ?? '').trim();
    if (!text) {
      throw this.fail('searchNeedText');
    }
    const stops = await this.call(() => this.api.searchStops(text, SEARCH_RESULTS));
    if (stops.length === 0) {
      throw this.fail('searchNone', { query: text });
    }
    return each(
      (lang) =>
        `${say(TEXT, lang, 'searchFound', { count: stops.length })}\n${stops
          .map((stop) => `• ${this.stopLabel(stop, lang)}`)
          .join('\n')}\n${say(TEXT, lang, 'searchHint')}`,
    );
  }

  async addStop({ stop: query, lines: lineText, direction, types: typeField } = {}) {
    const text = String(query ?? '').trim();
    if (!text) {
      throw this.fail('searchNeedText');
    }
    let stop;
    const id = parseStopId(text);
    if (id !== null) {
      stop = { id, name: null };
    } else {
      const found = await this.call(() => this.api.searchStops(text, SEARCH_RESULTS));
      const exact = found.filter((candidate) => fold(candidate.name) === fold(text));
      const candidates = exact.length > 0 ? exact : found;
      if (candidates.length === 0) {
        throw this.fail('addUnknown', { query: text });
      }
      if (candidates.length > 1) {
        throw new ActionFailure(
          each(
            (lang) =>
              `${say(TEXT, lang, 'addAmbiguous')}\n${candidates
                .map((candidate) => `• ${this.stopLabel(candidate, lang)}`)
                .join('\n')}`,
          ),
        );
      }
      stop = candidates[0];
    }
    const types = parseTypes(typeField);
    const lines = parseLines(lineText);
    // The lines and destinations of the next 12 hours, to check the filters
    // (and the name of a stop given by its number).
    const raw = await this.call(() => this.api.departures(stop.id, CHECK_WINDOW_MINUTES));
    const departures = parseDepartures(raw, this.now());
    if (!stop.name) {
      const named = raw.find((entry) => String(entry?.stopExtId) === stop.id) ?? raw[0];
      if (!named?.stop) {
        throw this.fail('addUnknown', { query: text });
      }
      stop.name = String(named.stop).trim();
    }
    const ofTypes = applyFilters(departures, { types });
    const missing = lines.filter((line) => !ofTypes.some((d) => lineMatches(d, line)));
    if (missing.length > 0) {
      throw this.fail('addUnknownLines', {
        lines: missing.join(', '),
        available:
          clip(
            [...new Set(ofTypes.map((d) => d.line))]
              .sort((a, b) => a.localeCompare(b, 'da', { numeric: true }))
              .join(', '),
            160,
          ) || '—',
      });
    }
    const wantedDirection = clip(String(direction ?? '').trim(), 40);
    if (wantedDirection) {
      // Checked like the lines: a typo would give a device that never counts down.
      const kept = applyFilters(departures, { lines, types });
      if (applyFilters(kept, { direction: wantedDirection }).length === 0) {
        throw this.fail('addUnknownDirection', {
          direction: wantedDirection,
          available:
            clip(
              [...new Set(kept.map((d) => d.destination))]
                .sort((x, y) => x.localeCompare(y, 'da'))
                .join(', '),
              160,
            ) || '—',
        });
      }
    }
    const watch = { id: stop.id, name: stop.name, lines, direction: wantedDirection, types };
    const key = watchKey(watch);
    if (this.watches.some((known) => watchKey(known) === key)) {
      throw this.fail('alreadyWatched', { name: watchName(watch, this.config.language) });
    }
    if (this.watches.length >= MAX_WATCHES) {
      throw this.fail('tooMany', { max: MAX_WATCHES });
    }
    this.watches.push(watch);
    this.removed = this.removed.filter((removed) => removed !== key);
    await this.save();
    await this.publishDiscovered();
    logger.info(`Stop added: ${watchName(watch, 'en')} (${stop.id})`);
    return each((lang) => say(TEXT, lang, 'added', { name: watchName(watch, lang) }));
  }

  async remove({ name } = {}) {
    const text = fold(name);
    const id = parseStopId(name);
    const matches = this.watches.filter(
      (watch) =>
        LANGS.some((lang) => fold(watchName(watch, lang)) === text) ||
        watchKey(watch) === text ||
        (id !== null && watch.id === id),
    );
    const found = matches.length > 0 ? matches : this.watches.filter((w) => fold(w.name) === text);
    if (found.length === 0) {
      throw this.fail('removeUnknown', { query: String(name ?? '').trim() });
    }
    if (found.length > 1) {
      throw this.fail('removeAmbiguous');
    }
    const [watch] = found;
    this.watches = this.watches.filter((known) => known !== watch);
    const key = watchKey(watch);
    this.boards.delete(key);
    // Added again later, the stop starts afresh: nothing it held is news.
    this.soonDone.delete(key);
    this.delayDone.delete(key);
    this.checkedNow.delete(key);
    this.memory.checked = this.memory.checked.filter((checked) => checked !== key);
    for (const memoryKey of Object.keys(this.memory.announced)) {
      if (memoryKey.startsWith(`${key}|`)) {
        delete this.memory.announced[memoryKey];
      }
    }
    if (!this.removed.includes(key)) {
      this.removed.push(key);
    }
    await this.save();
    await this.publishDiscovered();
    logger.info(`Stop removed: ${watchName(watch, 'en')}`);
    return each((lang) => say(TEXT, lang, 'removed', { name: watchName(watch, lang) }));
  }

  status() {
    return each((lang) => {
      const out = [];
      if (!this.config.accessId) {
        out.push(say(TEXT, lang, 'keyMissing'));
      }
      if (this.watches.length === 0) {
        out.push(say(TEXT, lang, 'statusNone'));
        return out.join('\n');
      }
      out.push(say(TEXT, lang, 'statusHeader', { count: this.watches.length }));
      for (const watch of this.watches) {
        const created = this.isCreated(this.deviceId(watch));
        out.push(
          `• ${watchName(watch, lang)} [${watch.id}] — ${say(TEXT, lang, created ? 'statusCreated' : 'statusNotCreated')}`,
        );
      }
      out.push(
        this.refreshedAt
          ? say(TEXT, lang, 'statusRefreshed', {
              age: Math.round((this.now() - this.refreshedAt) / 60000),
            })
          : say(TEXT, lang, 'statusNeverRefreshed'),
      );
      if (this.pause === 'quiet' && this.nextReadAt > this.now()) {
        out.push(say(TEXT, lang, 'statusPaused', { time: clockTime(this.nextReadAt) }));
      }
      if (this.lastError) {
        out.push(say(TEXT, lang, 'statusError', { error: this.lastError }));
      }
      out.push(say(TEXT, lang, 'statusUsage', { count: this.usage.count }));
      return out.join('\n');
    });
  }

  /** "Bus 5C to Husum Torv at Nørreport St.: in 3 and 7 min (4 min late)". */
  sentence(watch, group, language) {
    const [first, second] = group;
    let when;
    if (!second) {
      when = first.minutes === 0 ? say(TEXT, language, 'now') : say(TEXT, language, 'in', first);
    } else {
      when =
        first.minutes === 0
          ? say(TEXT, language, 'nowThen', { second: second.minutes })
          : say(TEXT, language, 'inTwo', { first: first.minutes, second: second.minutes });
    }
    const late = first.delay > 0 ? say(TEXT, language, 'delayedNote', first) : '';
    return (
      say(TEXT, language, 'sentence', {
        line: first.label,
        destination: first.destination,
        stop: watch.name,
        when,
      }) + late
    );
  }
}

export { TYPES };
