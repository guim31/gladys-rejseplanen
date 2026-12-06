// -----------------------------------------------------------------------------
// Rejseplanen API 2.0 (HAFAS ReST, https://www.rejseplanen.dk/api), the
// Danish journey planner of every operator (DSB, Movia, Metro, Midttrafik,
// ferries...). A free personal key (`accessId`, from Rejseplanen Labs) is
// required on every request; the old keyless API (xmlopen.rejseplanen.dk) is
// closed.
//
// - location.name: the stops matching a name (stop search);
// - departureBoard: the departures of one stop in the next minutes.
//
// The private quota is 50,000 requests a month: one request per distinct stop
// and read, no request at all without a created device (src/service.js).
// The key travels in the query string: a URL is never logged nor put in an
// error message, errors name the host only.
// -----------------------------------------------------------------------------

export const API_URL = 'https://www.rejseplanen.dk/api';
const HOST = 'www.rejseplanen.dk';
const TIMEOUT_MS = 15000;

// Minutes of departures read at each refresh; a stop quiet for that long
// pauses the reads (src/service.js).
export const WINDOW_MINUTES = 60;
// Minutes read once when a stop is added, to check its lines and directions.
export const CHECK_WINDOW_MINUTES = 720;

// Stop numbers (`extId`): "8600617" (Roskilde St.), "6555" (a bus stop).
export const STOP_ID = /^\d{3,10}$/;

export class RejseplanenError extends Error {
  /**
   * @param {string} message
   * @param {object} [details]
   * @param {number} [details.status] HTTP status
   * @param {string} [details.kind] 'key' (key refused), 'quota', 'stop' (unknown stop)
   */
  constructor(message, { status, kind } = {}) {
    super(message);
    this.status = status;
    this.kind = kind;
  }
}

/** "8600617" → "8600617"; anything else → null. */
export function parseStopId(text) {
  const value = String(text ?? '').trim();
  return STOP_ID.test(value) ? value : null;
}

// HAFAS error codes (`errorCode` of the answer).
function kindOf(status, code) {
  if (status === 401 || status === 403 || code === 'API_AUTH') {
    return 'key';
  }
  if (status === 429 || code === 'API_QUOTA' || code === 'API_TOO_MANY_REQUESTS') {
    return 'quota';
  }
  if (/^SVC_LOC/.test(code ?? '')) {
    return 'stop';
  }
  return undefined;
}

const HINTS = { key: ' (key refused)', quota: ' (quota)', stop: ' (unknown stop)' };

/** A list from a HAFAS JSON answer: an absent key is an empty list, one item a list of one. */
export const asList = (value) => {
  if (Array.isArray(value)) {
    return value;
  }
  return value ? [value] : [];
};

export class Rejseplanen {
  /**
   * @param {object} [options]
   * @param {typeof fetch} [options.fetch]
   * @param {() => string} [options.accessId] read at each request (config hot reload)
   */
  constructor({ fetch: fetchImpl = globalThis.fetch, accessId = () => '' } = {}) {
    this.fetch = fetchImpl;
    this.accessId = accessId;
    // Requests sent (the quota is counted by Rejseplanen per month).
    this.onRequest = () => {};
  }

  async get(service, params) {
    const key = this.accessId();
    if (!key) {
      throw new RejseplanenError(`${HOST}: no key`, { kind: 'key' });
    }
    const url = new URL(`${API_URL}/${service}`);
    for (const [name, value] of Object.entries(params)) {
      url.searchParams.set(name, String(value));
    }
    url.searchParams.set('format', 'json');
    url.searchParams.set('accessId', key);
    this.onRequest();
    let response;
    try {
      response = await this.fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new RejseplanenError(
        `${HOST}: ${err.name === 'TimeoutError' ? 'timeout' : 'unreachable'}`,
      );
    }
    const body = await response.json().catch(() => null);
    // HAFAS says what went wrong in the body: { errorCode, errorText }.
    const code = typeof body?.errorCode === 'string' ? body.errorCode : undefined;
    if (code === 'SVC_NO_RESULT') {
      return {};
    }
    if (!response.ok || code) {
      const kind = kindOf(response.status, code);
      const what = response.ok ? code : `HTTP ${response.status}`;
      throw new RejseplanenError(`${HOST}: ${what}${HINTS[kind] ?? ''}`, {
        status: response.status,
        kind,
      });
    }
    if (!body || typeof body !== 'object') {
      throw new RejseplanenError(`${HOST}: invalid JSON`);
    }
    return body;
  }

  /**
   * The stops matching a name: [{ id, name, classes }].
   * @param {string} text
   * @param {number} size
   */
  async searchStops(text, size = 8) {
    const body = await this.get('location.name', { input: text, type: 'S', maxNo: size });
    return asList(body.stopLocationOrCoordLocation)
      .map((entry) => entry?.StopLocation)
      .filter((stop) => stop && parseStopId(stop.extId))
      .slice(0, size)
      .map((stop) => ({
        id: String(stop.extId),
        name: String(stop.name ?? stop.extId).trim(),
        classes: [
          ...new Set(
            asList(stop.productAtStop)
              .map((product) => Number(product?.cls))
              .filter(Number.isInteger),
          ),
        ],
      }));
  }

  /**
   * The raw departures of a stop in the next `minutes`.
   * @param {string} id stop number
   * @param {number} [minutes]
   * @returns {Promise<object[]>}
   */
  async departures(id, minutes = WINDOW_MINUTES) {
    const stop = parseStopId(id);
    if (!stop) {
      throw new RejseplanenError(`${HOST}: invalid stop`, { kind: 'stop' });
    }
    // maxJourneys -1: every departure of the window, never a default cap.
    const body = await this.get('departureBoard', {
      id: stop,
      duration: minutes,
      maxJourneys: -1,
    });
    return asList(body.Departure);
  }
}
