// -----------------------------------------------------------------------------
// From the Rejseplanen answers to what a watched stop shows: departures (times
// in milliseconds, minutes to wait, delay, track, cancellation) kept by the
// filters of the watch (lines, direction, transport types). Pure functions:
// the clock is a parameter.
// -----------------------------------------------------------------------------

/** Lower case, without accents: "Nørreport" matches "norreport". */
export function fold(text) {
  return String(text ?? '')
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[åÅ]/g, 'aa')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Transport types offered to the user, from the HAFAS product classes
// (`cls`, a bit each) of Rejseplanen: trains (IC, ICL, regional, local and
// long distance), S-tog, Metro, light rail (letbane), buses (city, express,
// night, flexible) and ferries. Flights (4096) count as "other".
export const TYPE_CLASSES = {
  train: [1, 2, 4, 8],
  s_tog: [16],
  metro: [1024],
  light_rail: [2048],
  bus: [32, 64, 128, 256],
  ferry: [512],
};
export const TYPES = Object.keys(TYPE_CLASSES);

/** The transport type of a product class ("other" when unknown). */
export function typeOf(cls) {
  const value = Number(cls);
  return TYPES.find((type) => TYPE_CLASSES[type].includes(value)) ?? 'other';
}

export const DK_ZONE = 'Europe/Copenhagen';
const zoneParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: DK_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** Offset of Copenhagen from UTC at `ms`, in milliseconds (1 or 2 hours). */
function copenhagenOffset(ms) {
  const parts = Object.fromEntries(
    zoneParts.formatToParts(new Date(ms)).map((part) => [part.type, part.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * "2025-05-23" + "11:10:00" (Danish time, as Rejseplanen writes them) → epoch
 * ms; NaN when unreadable.
 */
export function parseDkTime(date, time) {
  const day = String(date ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const clock = String(time ?? '').match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!day || !clock) {
    return NaN;
  }
  const [, y, mo, d] = day.map(Number);
  const [, h, mi, s] = clock.map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi, Number.isFinite(s) ? s : 0);
  // Two passes: the offset at the guessed instant, then at the corrected one
  // (right at a daylight saving change).
  let guess = wall - copenhagenOffset(wall);
  guess = wall - copenhagenOffset(guess);
  return guess;
}

const clean = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

const isTrue = (value) => value === true || value === 'true';

/**
 * One departure per entry of the API, soonest first; the ones already gone
 * (an answer a minute old) are dropped.
 * @param {object[]} raw `Departure` of the API
 * @param {number} now ms
 */
export function parseDepartures(raw, now) {
  const departures = [];
  const seen = new Set();
  for (const entry of raw ?? []) {
    const aimed = parseDkTime(entry?.date, entry?.time);
    const realtime = Boolean(entry?.rtTime);
    const expected = realtime ? parseDkTime(entry.rtDate ?? entry.date, entry.rtTime) : aimed;
    if (!Number.isFinite(aimed) || !Number.isFinite(expected) || expected < now - 60000) {
      continue;
    }
    const product = entry.ProductAtStop ?? (Array.isArray(entry.Product) ? entry.Product[0] : {});
    const label = clean(entry.name || product?.name) || '?';
    // The short line ("5C", "A", "M2", "210R"); a train has none: its name.
    const line = clean(product?.line) || label;
    const key = `${entry.JourneyDetailRef?.ref ?? `${label}|${entry.date}|${entry.time}`}|${entry.stopExtId ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    departures.push({
      key,
      label,
      line,
      type: typeOf(product?.cls),
      destination: clean(entry.direction) || '?',
      // The real-time track first; an empty value never hides the planned one.
      platform:
        clean(entry.rtTrack) ||
        clean(entry.rtPlatform?.text) ||
        clean(entry.track) ||
        clean(entry.platform?.text),
      aimed,
      expected,
      minutes: Math.max(0, Math.floor((expected - now) / 60000)),
      // Early departures are not a delay: 0.
      delay: Math.max(0, Math.round((expected - aimed) / 60000)),
      cancelled: isTrue(entry.cancelled),
      realtime,
    });
  }
  return departures.sort((a, b) => a.expected - b.expected);
}

/** A departure matches a typed line: "5C", "Bus 5C", "A", "S-tog A", "IC". */
export function lineMatches(departure, text) {
  const wanted = fold(text);
  return (
    wanted !== '' &&
    (fold(departure.line) === wanted ||
      fold(departure.label) === wanted ||
      // "IC" or "Re": every train of that category.
      fold(departure.label.split(' ')[0]) === wanted)
  );
}

/**
 * The departures a watch keeps: its lines, its direction (part of the
 * destination, accents and case ignored), its transport types.
 * @param {object[]} departures from parseDepartures
 * @param {{ lines?: string[], direction?: string, types?: string[] }} watch
 */
export function applyFilters(departures, watch) {
  const lines = watch.lines ?? [];
  const types = new Set(watch.types ?? []);
  const direction = fold(watch.direction);
  return departures.filter(
    (departure) =>
      (lines.length === 0 || lines.some((line) => lineMatches(departure, line))) &&
      (!direction || fold(departure.destination).includes(direction)) &&
      (types.size === 0 || types.has(departure.type)),
  );
}

/**
 * The departures of an earlier read, as of `now`: minutes counted again from
 * the expected time, the ones gone dropped. A board read minutes ago never
 * shows a frozen countdown.
 */
export const aged = (departures, now) =>
  departures
    .filter((departure) => departure.expected >= now - 60000)
    .map((departure) => ({
      ...departure,
      minutes: Math.max(0, Math.floor((departure.expected - now) / 60000)),
    }));

/** The departures that will run: not cancelled. */
export const running = (departures) => departures.filter((departure) => !departure.cancelled);

const clockFormat = new Map();

/** "07:45" in the time zone of the container (TZ, set by Gladys). */
export function clockTime(ms) {
  const zone = process.env.TZ || undefined;
  if (!clockFormat.has(zone)) {
    clockFormat.set(
      zone,
      new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: zone,
      }),
    );
  }
  return clockFormat.get(zone).format(new Date(ms));
}
