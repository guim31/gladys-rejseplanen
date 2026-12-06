# Rejseplanen

Next departures of your Danish stops in Gladys: buses, S-tog, Metro, trains, light rail and ferries,
with delays, tracks and cancellations, in real time.

The data comes from **Rejseplanen**, the Danish journey planner of every operator (DSB, Movia,
Metroselskabet, Midttrafik, ferries…), through its official **API 2.0**. It needs a **free personal
key** (`accessId`), requested from Rejseplanen Labs. The old keyless API (`xmlopen.rejseplanen.dk`)
is closed. This integration is not affiliated with Rejseplanen.

**Developed without a Rejseplanen key: feedback welcome.** It was tested against a faithful fake
server (real Rejseplanen answers and the HAFAS documentation), not against the live API.

## What you get

- **A device per watched stop** (optionally filtered by lines, direction or transport types): next
  departure and following departure (minutes), delay of the next departure (minutes), its line and
  destination (text), its track (text) and the number of cancelled departures in the next hour.
- **A dashboard widget** with the next departures of a stop: time, minutes, delay, track, cancelled
  departures in red.
- **Three scene triggers**: time to leave, departure delayed, departure cancelled.
- **A scene action** that reads the next departures of a stop, with a sentence ready to send by
  message or speaker.

## Requirements

- Gladys Assistant 5.3.0 or later.
- A free Rejseplanen API key (`accessId`), see below.
- Internet access from the Gladys host (the integration calls `www.rejseplanen.dk`).

## Installation

1. In Gladys, open **Integrations → Install from GitHub**.
2. Paste `https://github.com/guim31/gladys-rejseplanen` and install.
3. Open the integration's **Configuration** tab.

## Configuration

### Getting a key

1. Open [Rejseplanen Labs](https://labs.rejseplanen.dk) and fill in the request form for an API
   2.0 key (free for private, non-commercial use).
2. Rejseplanen sends you the key (`accessId`) by email.
3. Paste it in **Rejseplanen API key (accessId)** and save.

### Settings

- **Language of the texts**: language of the feature names (set when a device is created), of the
  widget and of the scene sentences. Stop and destination names stay in Danish.
- **Refresh interval**: 1, 2, 3, 5 (default), 10 or 15 minutes. Each read costs one request per
  watched stop. Between two reads the countdowns go on from the expected times.

### Adding a stop

1. **Find a stop**: type a name (`Nørreport`, `Aarhus H`…). The answer lists the matching stops with
   their transport types and number, `Nørreport St. · Train, S-tog, Metro [8600646]` for example.
2. **Add a stop**: type the number (or the exact name when it is unique). Optional filters:
   - **Lines**: `5C, 350S` keeps only these lines, as Rejseplanen writes them (`A`, `M2`, `210R`,
     or `IC` for every InterCity train). They are checked against the next 12 hours.
   - **Direction**: `Husum` keeps only the departures whose destination contains this text (accents
     and case ignored), checked against the next 12 hours.
   - **Transport types**: train, S-tog, Metro, light rail, bus, ferry; none ticked means all.
3. Open the **Discover** tab and add the device to Gladys.

The same stop with other filters makes another device: add Nørreport towards Lufthavnen and towards
Vanløse to follow both directions. Up to 10 stops can be watched.

### Removing a stop, checking the state

- **Remove a stop**: type its name as shown by the status (`Nørreport St. (5C · Bus)`) or its
  number. Its device stays in Gladys until you delete it.
- **Show what is watched**: the stops, whether their device exists, the last read, the pause when
  no departure is near, the last error and the requests of the month.

## Devices

| Feature              | Type           | Content                                                       |
| -------------------- | -------------- | ------------------------------------------------------------- |
| Next departure       | duration (min) | minutes before the next departure that runs (0 = leaving now) |
| Following departure  | duration (min) | minutes before the one after                                  |
| Delay                | duration (min) | delay of the next departure (0 when on time or early)         |
| Line and destination | text           | `Bus 5C → Husum Torv`                                         |
| Track                | text           | `Track 3`, or `—` when Rejseplanen gives none (buses)         |
| Cancelled departures | counter        | cancelled departures in the next hour (kept by the filters)   |

Cancelled departures are skipped by the countdowns. With no departure announced, the countdowns
show 1440 minutes. Only the departures kept by the filters count.

## Dashboard widget

**Next departures**: choose a stop. The widget shows its next eight departures (line, destination,
expected time, minutes, delay, track): green when counted down in real time, orange when two minutes
late or more, red when cancelled, grey for a timetable time. The heading is the name you gave the
device in Gladys. Two settings hide the cancelled departures and the legend.

## Scene triggers

Each trigger can be limited to a stop, to a line (exactly as Rejseplanen writes it, case included: `5C`, `A`, `M2`; a
train is known by its name, `IC 50141`) and to transport types.

- **Time to leave**: a departure leaves in the chosen number of minutes (1 to 20). Fires once per
  departure, when its countdown reaches the number. A departure first seen inside the window does
  not fire.
- **Departure delayed**: a departure is late by the chosen number of minutes or more (1 to 60).
  Once per departure and threshold.
- **Departure cancelled**: a departure is cancelled. Once per departure.

Variables passed to the scene: stop, line, line name (`Bus 5C`), transport type (`train`, `s_tog`,
`metro`, `light_rail`, `bus`, `ferry`), destination, track, scheduled and expected times, minutes,
delay. What is already there when the integration starts is not announced; cancellations already
announced are not announced again after a restart.

## Scene actions

**Read the next departures**: choose a stop, optionally a line. Outputs: a sentence
(`Bus 5C to Husum Torv at Nørreport St.: in 6 and 9 min (4 min late)`), the stop, line, destination,
minutes to wait, minutes to the following one, delay, expected time, track, real time (1/0) and the
number of cancelled departures. The sentence follows the language of the configuration.

## Scene examples

- **Leave for the S-tog**: trigger "Time to leave", stop Nørreport St. (A), 7 min → send "Your
  S-tog leaves in {{minutes}} min from track {{platform}}" and blink the hall light.
- **Morning briefing**: at 7:00 on weekdays, action "Read the next departures" → send its sentence
  to the kitchen speaker.
- **Warn of a cancelled train**: trigger "Departure cancelled", stop Roskilde St., type train → send
  a message with the destination and the scheduled time.

## Data, refresh and quotas

A private Rejseplanen key allows **50,000 requests a month**. The integration spends them sparingly:

- only the devices created in Gladys are read, one request per distinct stop and read (two watches
  of the same stop share it), with a one-hour window;
- between two reads, a tick every 30 seconds ages the board (countdowns, "time to leave") without
  any request;
- when no watched stop has a departure in the next 30 minutes (at night, on a quiet line), the reads
  pause until 25 minutes before the first one, or for 30 minutes when nothing is announced;
- a quota answer (HTTP 429) pauses the reads 15 minutes; a refused key stops them until the key
  changes; the widget and the scene action never trigger a read;
- searching or adding a stop costs one request each (adding reads 12 hours to check the filters).

One stop read every 5 minutes, day and night, is about 8,600 requests a month; every minute, about
43,000. The status shows the requests counted this month. Departures are Rejseplanen's real time when
the vehicle is tracked, else the timetable.

## Troubleshooting

- **"Enter your Rejseplanen API key"**: paste the key received from Rejseplanen Labs in the
  configuration.
- **"Rejseplanen refuses the API key"**: check the key (no space, the whole value); nothing is read
  until it changes.
- **"Rejseplanen quota reached"**: read less often or watch fewer stops; the reads resume after 15
  minutes.
- **No device in Discover**: add the stop first, with "Add a stop".
- **A line filter is refused**: the answer lists the lines seen at the stop in the next 12 hours;
  type the line as written there.
- **Several stops share a name** (the station and its bus stops, `Roskilde St.`): use the number
  shown by "Find a stop".
- **A trigger does not fire**: check the line (as Rejseplanen writes it) and that the device exists
  in Gladys: only created devices are read.

## Limits

- Developed without a Rejseplanen key and without living in Denmark: feedback welcome.
- Feature names are set when the device is created.
- Between two reads, a new delay or cancellation shows at the next read only.
- The traffic messages of Rejseplanen are not read.
- Stop and destination names are in Danish, as Rejseplanen writes them.

## Credits

Data: [Rejseplanen](https://www.rejseplanen.dk) API 2.0. Real answers in the tests from
[pyRejseplan](https://github.com/Jawar19/pyRejseplan) (MIT, Jawar19), the library of the Home
Assistant Rejseplanen integration. Inspired by that integration and by `gladys-sl-stockholm`.
