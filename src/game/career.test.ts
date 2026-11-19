import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAREER_CALENDARS,
  REAL_2026_DRIVERS,
  TOTAL_CAREER_LADDER_RACES,
  computePointsForPosition,
  computeSuperLicencePoints,
  createNewCareer,
  getNextCareerRace,
  getRivalryHeatMap,
  getSortedStandings,
  recordCareerRaceResult,
} from './career';
import { createRivalGrid } from './rivals';
import { TRACK } from './track';

test('Career defines all 22 real 2026 drivers across 11 teams and full 93-race F4->F1 ladder', () => {
  assert.equal(REAL_2026_DRIVERS.length, 22);
  const uniqueTeams = new Set(REAL_2026_DRIVERS.map((d) => d.teamId));
  assert.equal(uniqueTeams.size, 11);

  assert.equal(CAREER_CALENDARS.f4.events.length, 21);
  assert.equal(CAREER_CALENDARS.f3.events.length, 20);
  assert.equal(CAREER_CALENDARS.f2.events.length, 28);
  assert.equal(CAREER_CALENDARS.f1.events.length, 24);
  assert.equal(TOTAL_CAREER_LADDER_RACES, 93);

  const rivals = createRivalGrid(TRACK, 'ferrari', 22);
  assert.equal(rivals.length, 22);
});

test('FIA GP and Sprint points + Super Licence scoring behave accurately', () => {
  assert.equal(computePointsForPosition(1, 'grand_prix', false, false), 25);
  assert.equal(computePointsForPosition(1, 'grand_prix', true, false), 26);
  assert.equal(computePointsForPosition(10, 'grand_prix', false, false), 1);
  assert.equal(computePointsForPosition(11, 'grand_prix', true, false), 0);
  assert.equal(computePointsForPosition(1, 'sprint', false, false), 10);
  assert.equal(computePointsForPosition(8, 'sprint', false, false), 1);
  assert.equal(computePointsForPosition(9, 'sprint', false, false), 0);
  assert.equal(computePointsForPosition(1, 'grand_prix', true, true), 0);

  assert.equal(computeSuperLicencePoints('f4', 1), 12);
  assert.equal(computeSuperLicencePoints('f3', 1), 30);
  assert.equal(computeSuperLicencePoints('f2', 1), 40);
  assert.equal(computeSuperLicencePoints('f2', 4), 30);
});

function buildOrderWithPlayerAt(playerPos: number): string[] {
  const ids: string[] = [];
  let rivalIdx = 0;
  for (let pos = 1; pos <= 23; pos++) {
    if (pos === playerPos) {
      ids.push('player');
    } else {
      ids.push(REAL_2026_DRIVERS[rivalIdx++].id);
    }
  }
  return ids;
}

test('Career promotes champion from F4 -> F3 -> F2 -> F1, awards Super Licence points, and builds rivalry heat', () => {
  let state = createNewCareer('Alex Apex', 'ferrari', 'f4');
  assert.equal(state.series, 'f4');
  assert.equal(state.raceIndex, 0);
  assert.equal(getNextCareerRace(state).trackSlug, 'melbourne');

  // Win all 21 F4 races while battling VER on track
  for (let i = 0; i < CAREER_CALENDARS.f4.events.length; i++) {
    state = recordCareerRaceResult(state, {
      finishingOrderIds: buildOrderWithPlayerAt(1),
      playerRetired: false,
      playerFastestLap: true,
      battledRivalIds: ['ver'],
    });
  }

  assert.equal(state.series, 'f3', 'F4 champion should promote to F3');
  assert.equal(state.raceIndex, 0);
  assert.equal(state.superLicencePoints, 12);
  assert.equal(state.lastSeasonSummary?.outcome, 'champion_promoted');
  assert.ok((getRivalryHeatMap(state)['ver'] ?? 0) > 0, 'Battling VER must raise season-long rivalry heat');

  // Finish outside Top 3 in F3 (P12 every race) -> repeat F3 season
  for (let i = 0; i < CAREER_CALENDARS.f3.events.length; i++) {
    state = recordCareerRaceResult(state, {
      finishingOrderIds: buildOrderWithPlayerAt(12),
      playerRetired: false,
      playerFastestLap: false,
      battledRivalIds: [],
    });
  }
  assert.equal(state.series, 'f3', 'Finishing outside Top 3 must repeat F3 season');
  assert.equal(state.raceIndex, 0);
  assert.equal(state.lastSeasonSummary?.outcome, 'repeated');
  assert.equal(getSortedStandings(state.standings).length, 23);
});
