// -----------------------------------------------------------------------------
// The Gladys device of a watched stop (one per stop and set of filters):
// minutes to the next departure and to the following one, delay of the next
// one, its line and destination, its track, and the number of cancelled
// departures in the next hour.
//
// Read-only, no polling: the service refreshes everything on its own timer
// (src/service.js), Gladys never polls (`should_poll: false`). Countdowns and
// texts keep no history: a value re-read every minute whose past means nothing
// would write thousands of rows a day per stop.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { createHash } from 'node:crypto';
import { TYPES, fold, running } from './departures.js';
import { NAMES, TEXT, say, typeName } from './messages.js';

export const STOP_TYPE = 'stop';
// Published when nothing is announced (the countdown max, a day).
export const NO_DEPARTURE_MINUTES = 1440;
export const MAX_CANCELLED = 500;
export const MAX_TEXT_STATE = 200;
export const FEATURE_KEYS = ['next', 'following', 'delay', 'line', 'platform', 'cancelled'];

/** Shortens a text to `max` characters, with an ellipsis. */
export function clip(text, max) {
  const value = String(text ?? '');
  return value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`;
}

const slug = (text) =>
  fold(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The types of a watch in a stable order (the order of TYPES). */
export const sortTypes = (types) => TYPES.filter((type) => (types ?? []).includes(type));

/**
 * The platform id of a watch: the stop number, then its filters
 * ("8600646", "8600646-5c-to-husum-bus"). Two watches of the same stop with
 * other filters are two devices.
 */
export function watchKey(watch) {
  const parts = [
    ...(watch.lines ?? []).map(slug),
    ...(watch.direction ? ['to', slug(watch.direction)] : []),
    ...sortTypes(watch.types).map(slug),
  ].filter(Boolean);
  const key = [String(watch.id), ...parts].join('-');
  // Too long: cut, with a short hash of the whole so two keys never meet.
  return key.length <= 80
    ? key
    : `${key.slice(0, 71)}-${createHash('sha1').update(key).digest('hex').slice(0, 8)}`;
}

/** "Nørreport St. (5C · → Husum · Bus)": the name of a watch. */
export function watchName(watch, language) {
  const types = sortTypes(watch.types);
  const filters = [
    ...(watch.lines?.length ? [watch.lines.join(', ')] : []),
    ...(watch.direction ? [`→ ${watch.direction}`] : []),
    ...(types.length > 0 ? [types.map((type) => typeName(type, language)).join(', ')] : []),
  ];
  return filters.length > 0 ? `${watch.name} (${filters.join(' · ')})` : watch.name;
}

const readOnly = { read_only: true, has_feedback: false };

const countdown = (name, externalId) => ({
  name,
  external_id: externalId,
  category: DEVICE_FEATURE_CATEGORIES.DURATION,
  type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
  unit: DEVICE_FEATURE_UNITS.MINUTES,
  min: 0,
  max: NO_DEPARTURE_MINUTES,
  ...readOnly,
  keep_history: false,
});

const text = (name, externalId) => ({
  name,
  external_id: externalId,
  category: DEVICE_FEATURE_CATEGORIES.TEXT,
  type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
  // NOT NULL in the core, even for a text (422 on "Add to Gladys" without).
  min: 0,
  max: 0,
  ...readOnly,
  keep_history: false,
});

/**
 * The device of a watched stop.
 * @param {object} gladys
 * @param {{ id: string, name: string, lines: string[], direction: string, types: string[] }} watch
 * @param {string} language
 */
export function buildStopDevice(gladys, watch, language) {
  const ids = gladys.externalIds(STOP_TYPE, watchKey(watch));
  const names = NAMES[language] ?? NAMES.en;
  return {
    name: clip(`Rejseplanen · ${watchName(watch, language)}`, 80),
    external_id: ids.device,
    should_poll: false,
    // What is needed to watch the stop again when /data is lost.
    params: [
      { name: 'stop_id', value: String(watch.id) },
      { name: 'stop_name', value: watch.name },
      { name: 'lines', value: (watch.lines ?? []).join(',') },
      { name: 'direction', value: watch.direction ?? '' },
      { name: 'types', value: sortTypes(watch.types).join(',') },
    ],
    features: [
      countdown(names.next, ids.feature('next')),
      countdown(names.following, ids.feature('following')),
      countdown(names.delay, ids.feature('delay')),
      text(names.line, ids.feature('line')),
      text(names.platform, ids.feature('platform')),
      {
        name: names.cancelled,
        external_id: ids.feature('cancelled'),
        category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
        type: 'integer',
        min: 0,
        max: MAX_CANCELLED,
        ...readOnly,
        keep_history: true,
      },
    ],
  };
}

/** "Bus 5C → Husum Torv", or "no departure announced". */
export function lineText(departure, language) {
  return departure
    ? clip(`${departure.label} → ${departure.destination}`, MAX_TEXT_STATE)
    : say(TEXT, language, 'noDeparture');
}

/** "Track 3", or "—" (buses have none; a text state is never empty). */
export function platformText(departure, language) {
  return departure?.platform
    ? clip(say(TEXT, language, 'track', { track: departure.platform }), MAX_TEXT_STATE)
    : '—';
}

/**
 * The states of a watched stop.
 * @param {object} gladys
 * @param {object} watch
 * @param {object[]} departures the departures of the watch (applyFilters, aged)
 * @param {string} language
 */
export function stopStates(gladys, watch, departures, language) {
  const ids = gladys.externalIds(STOP_TYPE, watchKey(watch));
  const [next, following] = running(departures);
  const minutes = (departure) =>
    departure ? Math.min(departure.minutes, NO_DEPARTURE_MINUTES) : NO_DEPARTURE_MINUTES;
  return [
    { device_feature_external_id: ids.feature('next'), state: minutes(next) },
    { device_feature_external_id: ids.feature('following'), state: minutes(following) },
    {
      device_feature_external_id: ids.feature('delay'),
      state: next ? Math.min(next.delay, NO_DEPARTURE_MINUTES) : 0,
    },
    { device_feature_external_id: ids.feature('line'), text: lineText(next, language) },
    { device_feature_external_id: ids.feature('platform'), text: platformText(next, language) },
    {
      device_feature_external_id: ids.feature('cancelled'),
      state: Math.min(departures.filter((d) => d.cancelled).length, MAX_CANCELLED),
    },
  ];
}
