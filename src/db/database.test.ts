import test from 'node:test';
import assert from 'node:assert/strict';
import { ApexDatabase, computePointsForFinish, handleDbGet, handleDbPost } from './database';
import { createNewCareer } from '../game/career';

test('ApexDatabase initializes SQLite tables, records races, ranks track leaderboards, and aggregates driver stats', () => {
  const db = new ApexDatabase(':memory:');
  try {
    assert.equal(db.engine, 'sqlite');
    assert.equal(computePointsForFinish(1, false), 25);
    assert.equal(computePointsForFinish(1, true), 0);
    assert.equal(computePointsForFinish(11, false), 0);

    const r1 = db.recordRaceResult({
      driverId: 'drv_alpha',
      driverName: 'Max Apex',
      trackSlug: 'silverstone',
      series: 'f1',
      liveryId: 'red-bull',
      mode: 'quick',
      position: 2,
      totalCars: 23,
      laps: 3,
      raceTimeSec: 274.2,
      bestLapSec: 88.45,
      tireCompound: 'soft',
      aiDifficulty: 'pro',
      retired: false,
    });
    assert.equal(r1.pointsAwarded, 18);

    const r2 = db.recordRaceResult({
      driverId: 'drv_beta',
      driverName: 'Charles Apex',
      trackSlug: 'silverstone',
      series: 'f1',
      liveryId: 'ferrari',
      mode: 'career',
      position: 1,
      totalCars: 23,
      laps: 3,
      raceTimeSec: 269.8,
      bestLapSec: 87.12,
      tireCompound: 'medium',
      aiDifficulty: 'pro',
      retired: false,
    });
    assert.equal(r2.pointsAwarded, 25);

    // Retired race must be excluded from lap-time leaderboard
    db.recordRaceResult({
      driverId: 'drv_alpha',
      driverName: 'Max Apex',
      trackSlug: 'silverstone',
      series: 'f1',
      liveryId: 'red-bull',
      mode: 'quick',
      position: 23,
      totalCars: 23,
      laps: 3,
      raceTimeSec: 120.0,
      bestLapSec: 80.0,
      tireCompound: 'soft',
      aiDifficulty: 'pro',
      retired: true,
    });

    const lb = db.getTrackLeaderboard('silverstone', 'f1', 10);
    assert.equal(lb.length, 2);
    assert.equal(lb[0].rank, 1);
    assert.equal(lb[0].driverName, 'Charles Apex');
    assert.equal(lb[0].bestLapSec, 87.12);
    assert.equal(lb[1].rank, 2);
    assert.equal(lb[1].driverName, 'Max Apex');

    const alphaProfile = db.getDriverProfile('drv_alpha');
    assert.ok(alphaProfile);
    assert.equal(alphaProfile.totalRaces, 2);
    assert.equal(alphaProfile.wins, 0);
    assert.equal(alphaProfile.podiums, 1);
    assert.equal(alphaProfile.totalPoints, 18);

    const history = db.getRecentRaces('drv_alpha', 10);
    assert.equal(history.length, 2);

    const stats = db.getStats();
    assert.equal(stats.totalRaces, 3);
    assert.equal(stats.totalDrivers, 2);
    assert.equal(stats.tracksRecorded, 1);
  } finally {
    db.close();
  }
});

test('ApexDatabase persists career saves and HTTP handlers route GET/POST actions cleanly', () => {
  const db = new ApexDatabase(':memory:');
  try {
    const career = createNewCareer('Alex Racer', 'ferrari');
    const saveRes = handleDbPost(
      { action: 'save_career', driverId: 'drv_career_1', career },
      db
    );
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.stats?.totalCareers, 1);

    const loadRes = handleDbGet({ action: 'career', driverId: 'drv_career_1' }, db);
    assert.equal(loadRes.ok, true);
    assert.equal(loadRes.career?.driverName, 'Alex Racer');
    assert.equal(loadRes.career?.series, 'f4');

    const profileRes = handleDbPost(
      {
        action: 'update_profile',
        driverId: 'drv_career_1',
        driverName: 'Alex GT',
        liveryId: 'mclaren',
        series: 'f2',
      },
      db
    );
    assert.equal(profileRes.ok, true);
    assert.equal(profileRes.profile?.name, 'Alex GT');

    const delRes = handleDbPost(
      { action: 'delete_career', driverId: 'drv_career_1' },
      db
    );
    assert.equal(delRes.ok, true);
    assert.equal(db.loadCareer('drv_career_1'), null);
  } finally {
    db.close();
  }
});
