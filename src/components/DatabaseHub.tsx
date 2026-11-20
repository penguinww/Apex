import { Check, Database, History, RefreshCw, Trophy, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  DatabaseStats,
  DriverProfileRecord,
  LeaderboardEntry,
  RaceResultRecord,
} from '../db/types';
import { CAR_SERIES_LIST, type CarSeries } from '../game/carFactory';
import {
  fetchDriverHistoryFromDb,
  fetchTrackLeaderboardFromDb,
  updateDriverProfileInDb,
} from '../game/dbClient';
import { SHOWCASE_LIVERIES } from '../game/liveries';
import { formatRaceTime } from '../game/raceRules';
import { TRACK_CATALOG, getTrackCatalogEntry } from '../game/tracksCatalog';

interface DatabaseHubProps {
  open: boolean;
  driverId: string;
  driverName: string;
  activeTrackSlug: string;
  activeSeries: CarSeries;
  activeLiveryId: string;
  onChangeDriverName: (nextName: string) => void;
  onClose: () => void;
}

export function DatabaseHub({
  open,
  driverId,
  driverName,
  activeTrackSlug,
  activeSeries,
  activeLiveryId,
  onChangeDriverName,
  onClose,
}: DatabaseHubProps) {
  const [tab, setTab] = useState<'leaderboard' | 'history'>('leaderboard');
  const [selectedTrack, setSelectedTrack] = useState<string>(activeTrackSlug);
  const [selectedSeries, setSelectedSeries] = useState<CarSeries | 'all'>('all');
  const [nameInput, setNameInput] = useState<string>(driverName);
  const [nameSaved, setNameSaved] = useState(false);

  const [loading, setLoading] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [history, setHistory] = useState<RaceResultRecord[]>([]);
  const [profile, setProfile] = useState<DriverProfileRecord | null>(null);
  const [stats, setStats] = useState<DatabaseStats | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedTrack(activeTrackSlug);
      setNameInput(driverName);
    }
  }, [open, activeTrackSlug, driverName]);

  const refreshData = useCallback(async () => {
    setLoading(true);
    try {
      const [lbRes, histRes] = await Promise.all([
        fetchTrackLeaderboardFromDb(selectedTrack, selectedSeries, 20),
        fetchDriverHistoryFromDb(driverId, driverName, 25),
      ]);
      setLeaderboard(lbRes.entries);
      setHistory(histRes.history);
      setProfile(histRes.profile);
      setStats(lbRes.stats);
    } finally {
      setLoading(false);
    }
  }, [selectedTrack, selectedSeries, driverId, driverName]);

  useEffect(() => {
    if (!open) return;
    void refreshData();
  }, [open, refreshData]);

  const handleSaveName = async () => {
    const updated = await updateDriverProfileInDb(
      driverId,
      nameInput,
      activeLiveryId,
      activeSeries
    );
    setProfile(updated);
    onChangeDriverName(updated.name);
    setNameInput(updated.name);
    setNameSaved(true);
    window.setTimeout(() => setNameSaved(false), 1800);
  };

  if (!open) return null;

  const getLiveryColor = (liveryId: string) =>
    SHOWCASE_LIVERIES.find((l) => l.id === liveryId)?.swatchHex ?? '#ef4444';

  const engineLabel =
    stats?.engine === 'sqlite'
      ? 'SQLite DB Connected'
      : stats?.engine === 'memory'
      ? 'Server Memory DB'
      : 'Local Cache DB';

  return (
    <div
      data-testid="database-hub-modal"
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0c1017]/95 text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/12 bg-[#111722] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40">
              <Database className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-sm font-black tracking-wider text-white uppercase sm:text-base">
                FIA Telemetry &amp; Records Database
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {engineLabel}
                </span>
                {stats && (
                  <span>
                    · {stats.totalRaces} races · {stats.totalDrivers} drivers ·{' '}
                    {stats.tracksRecorded} circuits
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refreshData()}
              disabled={loading}
              title="Refresh from Database"
              className="flex h-8 cursor-pointer items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Database Hub"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Driver Profile Summary Bar */}
        <div className="grid grid-cols-1 gap-3 border-b border-white/10 bg-[#0f141e] px-4 py-3 sm:grid-cols-12 sm:items-center">
          <div className="flex items-center gap-2 sm:col-span-5">
            <input
              type="text"
              value={nameInput}
              maxLength={24}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveName();
              }}
              aria-label="Driver Callsign"
              placeholder="Driver Callsign"
              className="h-8 w-full rounded border border-white/15 bg-[#161e2b] px-2.5 text-xs font-bold tracking-wide text-white uppercase outline-none focus:border-emerald-400/70"
            />
            <button
              type="button"
              onClick={() => void handleSaveName()}
              className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded border border-emerald-400/45 bg-emerald-500/20 px-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30"
            >
              {nameSaved ? <Check className="h-3.5 w-3.5" /> : null}
              <span>{nameSaved ? 'Saved' : 'Save'}</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2 text-center sm:col-span-7">
            <div className="rounded border border-white/10 bg-[#141b27] px-2 py-1">
              <div className="text-[10px] font-semibold text-slate-400 uppercase">Races</div>
              <div className="font-telemetry text-sm font-black text-white">
                {profile?.totalRaces ?? 0}
              </div>
            </div>
            <div className="rounded border border-white/10 bg-[#141b27] px-2 py-1">
              <div className="text-[10px] font-semibold text-slate-400 uppercase">Wins</div>
              <div className="font-telemetry text-sm font-black text-amber-300">
                {profile?.wins ?? 0}
              </div>
            </div>
            <div className="rounded border border-white/10 bg-[#141b27] px-2 py-1">
              <div className="text-[10px] font-semibold text-slate-400 uppercase">Podiums</div>
              <div className="font-telemetry text-sm font-black text-cyan-300">
                {profile?.podiums ?? 0}
              </div>
            </div>
            <div className="rounded border border-white/10 bg-[#141b27] px-2 py-1">
              <div className="text-[10px] font-semibold text-slate-400 uppercase">FIA Pts</div>
              <div className="font-telemetry text-sm font-black text-emerald-300">
                {profile?.totalPoints ?? 0}
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Tabs & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('leaderboard')}
              className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-bold transition-colors ${
                tab === 'leaderboard'
                  ? 'bg-[#dc0700] text-white'
                  : 'border border-white/12 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              <span>Track Leaderboard</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-bold transition-colors ${
                tab === 'history'
                  ? 'bg-[#dc0700] text-white'
                  : 'border border-white/12 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Race History ({history.length})</span>
            </button>
          </div>

          {tab === 'leaderboard' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={selectedTrack}
                onChange={(e) => setSelectedTrack(e.target.value)}
                aria-label="Filter leaderboard circuit"
                className="h-8 rounded border border-white/15 bg-[#161e2b] px-2 text-xs font-semibold text-white outline-none"
              >
                {TRACK_CATALOG.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    R{t.round} · {t.circuitName}
                  </option>
                ))}
              </select>

              <div className="flex items-center rounded border border-white/15 bg-[#161e2b] p-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedSeries('all')}
                  className={`h-7 cursor-pointer rounded px-2 text-[11px] font-bold ${
                    selectedSeries === 'all'
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  ALL
                </button>
                {CAR_SERIES_LIST.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSeries(s.id)}
                    className={`h-7 cursor-pointer rounded px-2 text-[11px] font-bold ${
                      selectedSeries === s.id
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Data Table Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'leaderboard' ? (
            leaderboard.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
                <Trophy className="mx-auto mb-2 h-7 w-7 text-slate-500" />
                <p className="text-sm font-bold text-slate-200">
                  No lap records yet for {getTrackCatalogEntry(selectedTrack).circuitName}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Complete a race to automatically save your fastest lap and telemetry to the
                  database.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                      <th className="px-2 py-2">Pos</th>
                      <th className="px-2 py-2">Driver</th>
                      <th className="px-2 py-2">Series</th>
                      <th className="px-2 py-2">Best Lap</th>
                      <th className="px-2 py-2">Race Time</th>
                      <th className="px-2 py-2">Finish</th>
                      <th className="px-2 py-2">Tire</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {leaderboard.map((row) => (
                      <tr key={row.id} className="hover:bg-white/5">
                        <td className="px-2 py-2 font-telemetry font-black text-amber-300">
                          P{row.rank}
                        </td>
                        <td className="px-2 py-2 font-bold text-white">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-xs"
                              style={{ backgroundColor: getLiveryColor(row.liveryId) }}
                            />
                            {row.driverName}
                          </span>
                        </td>
                        <td className="px-2 py-2 font-bold text-slate-300 uppercase">
                          {row.series}
                        </td>
                        <td className="px-2 py-2 font-telemetry font-bold text-emerald-300">
                          {formatRaceTime(row.bestLapSec)}
                        </td>
                        <td className="px-2 py-2 font-telemetry text-slate-300">
                          {formatRaceTime(row.raceTimeSec)}
                        </td>
                        <td className="px-2 py-2 font-telemetry font-bold text-white">
                          P{row.position}
                        </td>
                        <td className="px-2 py-2 uppercase text-slate-300">{row.tireCompound}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : history.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
              <History className="mx-auto mb-2 h-7 w-7 text-slate-500" />
              <p className="text-sm font-bold text-slate-200">No completed races stored yet</p>
              <p className="mt-1 text-xs text-slate-400">
                Every Quick Race, Career Event, and Multiplayer session is logged here
                automatically.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                    <th className="px-2 py-2">Circuit</th>
                    <th className="px-2 py-2">Series</th>
                    <th className="px-2 py-2">Mode</th>
                    <th className="px-2 py-2">Finish</th>
                    <th className="px-2 py-2">Best Lap</th>
                    <th className="px-2 py-2">Points</th>
                    <th className="px-2 py-2">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {history.map((r) => {
                    const track = getTrackCatalogEntry(r.trackSlug);
                    return (
                      <tr key={r.id} className="hover:bg-white/5">
                        <td className="px-2 py-2 font-bold text-white">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-xs"
                              style={{ backgroundColor: getLiveryColor(r.liveryId) }}
                            />
                            {track.circuitName}
                          </span>
                        </td>
                        <td className="px-2 py-2 font-bold uppercase text-amber-300">
                          {r.series}
                        </td>
                        <td className="px-2 py-2 uppercase text-slate-300">{r.mode}</td>
                        <td className="px-2 py-2 font-telemetry font-bold text-white">
                          {r.retired ? (
                            <span className="text-red-400">DNF</span>
                          ) : (
                            `P${r.position}/${r.totalCars}`
                          )}
                        </td>
                        <td className="px-2 py-2 font-telemetry text-emerald-300">
                          {r.bestLapSec !== null ? formatRaceTime(r.bestLapSec) : '—'}
                        </td>
                        <td className="px-2 py-2 font-telemetry font-bold text-cyan-300">
                          +{r.pointsAwarded}
                        </td>
                        <td className="px-2 py-2 text-slate-400">
                          {new Date(r.createdAt).toLocaleDateString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
