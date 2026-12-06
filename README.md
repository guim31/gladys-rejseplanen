# Rejseplanen for Gladys Assistant

Next departures of your Danish stops in [Gladys Assistant](https://gladysassistant.com): buses,
S-tog, Metro, trains, light rail and ferries, with delays, tracks and cancellations, from the
official Rejseplanen API 2.0.

**Developed without a Rejseplanen key: feedback welcome.** The integration was tested against a
faithful fake server (real Rejseplanen answers and the HAFAS documentation), not against the live
API.

## What it does

- A device per watched stop, optionally filtered by lines, direction and transport types: next and
  following departure (minutes), delay of the next one, its line and destination, its track, and the
  number of cancelled departures in the next hour.
- A "Next departures" dashboard widget: time, minutes, delay, track, cancellations in red.
- Scene triggers: time to leave (1 to 20 minutes), departure delayed (1 to 60 minutes), departure
  cancelled; each limited to a stop, a line, transport types.
- A scene action reading the next departures, with a sentence ready for a message or a speaker.
- Texts and documentation in English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.3.0 or later, with internet access.
- A free Rejseplanen API 2.0 key (`accessId`), requested from
  [Rejseplanen Labs](https://labs.rejseplanen.dk) (private, non-commercial use: 50,000 requests a
  month). The old keyless API (`xmlopen.rejseplanen.dk`) is closed.

## Installation

1. In Gladys, open **Integrations → Install from GitHub**.
2. Paste `https://github.com/guim31/gladys-rejseplanen` and install.
3. In the **Configuration** tab, paste your key, then use **Find a stop** and **Add a stop**, and
   create the device in the **Discover** tab.

The full guide is in [`docs/en.md`](docs/en.md) ([fr](docs/fr.md), [de](docs/de.md),
[es](docs/es.md)).

## How it works

- `departureBoard` is read for each distinct watched stop (one request each, a one-hour window),
  only for the devices created in Gladys, every 5 minutes by default (1 to 15).
- Between two reads, a 30-second tick ages the board: the countdowns and the "time to leave" trigger
  follow the expected times without any request.
- When no watched stop has a departure in the next 30 minutes, the reads pause until 25 minutes
  before the first one (30 minutes when nothing is announced). A 429 pauses them 15 minutes; a
  refused key stops them until it changes.
- `location.name` serves the stop search. The key travels as `accessId` and is never logged.

## Limits

- Developed without a key and without living in Denmark: feedback welcome.
- A new delay or cancellation shows at the next read, not between two reads.
- The traffic messages of Rejseplanen are not read.
- Stop and destination names stay in Danish.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the SDK's fake Gladys and a fake Rejseplanen server (`test/helpers/world.js`)
that answers like the API: real answers in `test/fixtures/rejseplanen`, a 401 `API_AUTH` for a
wrong key, a 429 `API_QUOTA` for the quota. They never touch the network. See
[`CLAUDE.md`](CLAUDE.md) for the project rules.

## Credits

- Cover: the official Rejseplanen logo, redrawn from
  [Rejseplanen logo.jpg](https://commons.wikimedia.org/wiki/File:Rejseplanen_logo.jpg) on Wikimedia
  Commons (Joergenvig, CC BY-SA 3.0); the cover is shared under the same licence. The logo is a
  trademark of Rejseplanen A/S.
- Data: [Rejseplanen](https://www.rejseplanen.dk) API 2.0.
- Real API answers in the tests from [pyRejseplan](https://github.com/Jawar19/pyRejseplan) (MIT,
  © 2024 Jawar19), the library of the Home Assistant Rejseplanen integration, converted from XML to
  the JSON of the same API.
- Inspired by the Home Assistant Rejseplanen integration and by `gladys-sl-stockholm`.

Not affiliated with Rejseplanen A/S.

## License

Apache-2.0
