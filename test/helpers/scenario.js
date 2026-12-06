// -----------------------------------------------------------------------------
// A scenario staging every trigger on the Nørreport departures: the first read
// is silent; then, minute by minute (a tick each, no request), the countdowns
// cross the "time to leave" thresholds; at the next read, five minutes later,
// an S-tog is cancelled and a bus is 12 minutes late. The changes are made on
// the answers, as Rejseplanen would send them.
// -----------------------------------------------------------------------------

import { NORREPORT, action, create } from './world.js';

const find = (body, name, time) =>
  body.Departure.find((d) => d.name === name && d.time === `${time}:00`);

/** Resolves with the scene events fired after the first read. */
export async function stageEverything(world) {
  await action(world, 'add_stop', { stop: NORREPORT });
  const device = await create(world, 'Nørreport');
  const before = world.fake.sceneEvents.length;
  const body = world.network.stops[NORREPORT];
  // S-tog C (11:21): cancelled.
  find(body, 'S-tog C', '11:21').cancelled = true;
  // Bus 5C (11:22): 12 minutes late.
  const late = find(body, 'Bus 5C', '11:22');
  late.rtTime = '11:34:00';
  late.rtDate = late.date;
  for (let minute = 0; minute < 5; minute += 1) {
    world.clock.advance(60000);
    await world.service.tick();
  }
  return { device, events: world.fake.sceneEvents.slice(before) };
}
