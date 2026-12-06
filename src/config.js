// -----------------------------------------------------------------------------
// Integration configuration: the defaults (they mirror the `default` values of
// the manifest `config_schema`, test/manifest.test.js checks it) and the
// normalization of what Gladys sends (strings from the form).
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two reads of the departures. One request per distinct stop
// and read, on a private quota of 50,000 requests a month: one stop read every
// minute day and night would take 43,200 of them. Between two reads the
// countdowns go on from the expected times (src/service.js).
export const REFRESH_INTERVALS = [60, 120, 180, 300, 600, 900];

export const DEFAULT_CONFIG = {
  access_id: '',
  language: 'fr',
  refresh_interval: '300',
};

/**
 * @param {Record<string, unknown>} [raw] config returned by the SDK
 * @returns {{ language: string, refreshSeconds: number, accessId: string }}
 */
export function normalizeConfig(raw = {}) {
  const language = LANGUAGES.includes(raw?.language) ? raw.language : DEFAULT_CONFIG.language;
  const seconds = Number(raw?.refresh_interval ?? DEFAULT_CONFIG.refresh_interval);
  // A key pasted with spaces or quotes around it.
  const accessId = String(raw?.access_id ?? '')
    .trim()
    .replace(/^["']|["']$/g, '');
  return {
    language,
    refreshSeconds: REFRESH_INTERVALS.includes(seconds)
      ? seconds
      : Number(DEFAULT_CONFIG.refresh_interval),
    accessId,
  };
}
