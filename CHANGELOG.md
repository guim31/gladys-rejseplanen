# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-06

### Added

- A device per watched Danish stop (optionally filtered by lines, direction or
  transport types): next and following departure, delay, line and
  destination, track, cancelled departures in the next hour.
- Configuration actions to find, add and remove stops, and to show what is
  watched, the last read and the requests of the month.
- A "Next departures" dashboard widget, with delays, tracks and cancellations,
  and settings to hide the cancelled departures and the legend.
- Scene triggers: time to leave, departure delayed, departure cancelled.
- A scene action reading the next departures, with a sentence ready to send.
- Reads within the free quota of 50,000 requests a month: one request per stop,
  countdowns between reads, pauses at night and on a quota answer.
- Texts and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-rejseplanen/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-rejseplanen/releases/tag/v1.0.0
