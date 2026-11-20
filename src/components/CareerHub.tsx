import { Award, Calendar, Flame, Play, RotateCcw, Shield, Trophy, X } from 'lucide-react';
import { useState } from 'react';
import {
  CAREER_CALENDARS,
  SERIES_LADDER,
  TOTAL_CAREER_LADDER_RACES,
  createNewCareer,
  getNextCareerRace,
  getSortedStandings,
  type CareerState,
} from '../game/career';
import { CAR_SERIES_SPECS } from '../game/carFactory';
import { SHOWCASE_LIVERIES } from '../game/liveries';
import { getTrackCatalogEntry } from '../game/tracksCatalog';

interface CareerHubProps {
  open: boolean;
  career: CareerState | null;
  onCreateCareer: (career: CareerState) => void;
  onToggleFullLaps: (full: boolean) => void;
  onStartCareerRace: (career: CareerState) => void;
  onResetCareer: () => void;
  onClose: () => void;
}

export function CareerHub({
  open,
  career,
  onCreateCareer,
  onToggleFullLaps,
  onStartCareerRace,
  onResetCareer,
  onClose,
}: CareerHubProps) {
  const [driverName, setDriverName] = useState('Alex Mercer');
  const [liveryId, setLiveryId] = useState('ferrari');
  const [activeTab, setActiveTab] = useState<'overview' | 'standings' | 'calendar'>('overview');
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  // First-time Career Creation flow: Driver Name + Team Livery -> Starts F4 Round 1 Melbourne
  if (!career) {
    return (
      <div
        data-testid="career-hub"
        role="dialog"
        aria-modal="true"
        aria-label="Create Career Driver"
        className="absolute inset-0 z-40 flex items-center justify-center bg-[#070a0f]/88 p-2.5 sm:p-5"
      >
        <div className="mobile-scroll max-h-[92dvh] w-full max-w-lg rounded-xl border border-white/18 bg-[#0d121a] p-4 shadow-2xl sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wider text-white">
                START FIA CAREER — F4 TO F1
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                Climb the 93-race driver ladder: F4 (21) → F3 (20) → F2 (28) → F1 (24). Earn 40 Super Licence points.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Career Hub"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-[#151c27] text-slate-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="career-driver-name"
                className="block text-[11px] font-bold tracking-wider text-slate-300 uppercase"
              >
                Driver Name
              </label>
              <input
                id="career-driver-name"
                data-testid="career-driver-input"
                type="text"
                maxLength={24}
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Enter your driver name"
                className="mt-1.5 w-full rounded-md border border-white/20 bg-[#141b26] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-[#dc0700]"
              />
            </div>

            <div>
              <div className="text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                Team Livery (11 Official 2026 Teams)
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                {SHOWCASE_LIVERIES.map((liv) => {
                  const active = liveryId === liv.id;
                  return (
                    <button
                      key={liv.id}
                      type="button"
                      onClick={() => setLiveryId(liv.id)}
                      className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs font-semibold transition-colors ${
                        active
                          ? 'border-white bg-white/15 text-white'
                          : 'border-white/12 bg-[#141b26] text-slate-300 hover:border-white/35'
                      }`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-xs"
                        style={{ backgroundColor: liv.swatchHex }}
                      />
                      <span className="truncate">{liv.teamName}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border border-white/12 bg-[#121822] p-3 text-xs text-slate-300">
              <div className="font-bold text-white">Starting Entry: Formula 4 · Round 1 Melbourne</div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Finish Top 3 in the championship to earn promotion up the FIA ladder. Progress saves automatically in your browser.
              </p>
            </div>

            <button
              type="button"
              data-testid="career-create-btn"
              onClick={() => onCreateCareer(createNewCareer(driverName, liveryId, 'f4'))}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-[#dc0700] px-5 py-2.5 font-display text-base font-bold tracking-wider text-white shadow-lg hover:bg-[#f0130c]"
            >
              <Trophy className="h-4 w-4" aria-hidden="true" />
              <span>SIGN F4 CONTRACT &amp; ENTER PADDOCK</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const cal = CAREER_CALENDARS[career.series];
  const nextEvent = getNextCareerRace(career);
  const nextTrack = getTrackCatalogEntry(nextEvent.trackSlug);
  const sortedStandings = getSortedStandings(career.standings);
  const playerRank = sortedStandings.findIndex((s) => s.isPlayer) + 1;
  const playerRow = sortedStandings.find((s) => s.isPlayer);
  const topRivals = sortedStandings
    .filter((s) => !s.isPlayer)
    .sort((a, b) => b.rivalryHeat - a.rivalryHeat || b.points - a.points)
    .slice(0, 3);
  const currentLadderIdx = SERIES_LADDER.indexOf(career.series);
  const lapsForNextRace = career.fullRaceLength ? nextEvent.fullLaps : nextEvent.defaultLaps;

  return (
    <div
      data-testid="career-hub"
      role="dialog"
      aria-modal="true"
      aria-label="Career Paddock Hub"
      className="absolute inset-0 z-40 flex items-center justify-center bg-[#070a0f]/88 p-2.5 sm:p-5"
    >
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/18 bg-[#0d121a] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/12 bg-[#111722] px-4 py-2.5 sm:py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#dc0700] font-display text-lg font-bold text-white">
              {cal.shortTitle}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-bold tracking-wider text-white sm:text-xl">
                  {career.driverName.toUpperCase()}
                </h2>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-telemetry text-[10px] font-bold text-amber-300">
                  SEASON {career.seasonNumber}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {cal.title} · Race {career.raceIndex + 1}/{cal.totalRaces} · {TOTAL_CAREER_LADDER_RACES}-Race FIA Pathway
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Super Licence Meter */}
            <div
              data-testid="career-super-licence"
              className="flex items-center gap-1.5 rounded-md border border-white/15 bg-[#161e2b] px-2.5 py-1.5 text-xs"
            >
              <Shield className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span className="font-semibold text-slate-300">SL</span>
              <span className="font-telemetry font-bold text-white">
                {career.superLicencePoints}/40
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Career Hub"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-[#151c27] text-slate-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* FIA Ladder Bar F4 -> F3 -> F2 -> F1 + Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0b1018] px-4 py-2">
          <div className="flex items-center gap-1.5">
            {SERIES_LADDER.map((s, idx) => {
              const isCurrent = s === career.series;
              const isDone = idx < currentLadderIdx;
              return (
                <div
                  key={s}
                  className={`rounded px-2 py-0.5 font-display text-xs font-bold tracking-wider ${
                    isCurrent
                      ? 'bg-[#dc0700] text-white'
                      : isDone
                      ? 'bg-emerald-500/25 text-emerald-300'
                      : 'bg-white/6 text-slate-500'
                  }`}
                >
                  {s.toUpperCase()}
                </div>
              );
            })}
            {career.seasonsInCurrentSeries >= 2 && career.series !== 'f1' && (
              <span className="ml-1 text-[10px] font-bold text-amber-400">
                · Finish Top 3 to promote (2 seasons max target)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 rounded-md border border-white/12 bg-[#141b26] p-0.5">
            {(
              [
                { id: 'overview', label: 'Next Race' },
                { id: 'standings', label: 'Standings (23)' },
                { id: 'calendar', label: `Calendar (${cal.totalRaces})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`cursor-pointer rounded px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body Content */}
        <div className="mobile-scroll min-h-0 flex-1 p-3.5 sm:p-4">
          {career.lastSeasonSummary && (
            <div className="mb-3 flex items-center justify-between rounded-lg border border-amber-400/40 bg-amber-500/12 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-amber-400" aria-hidden="true" />
                <div>
                  <div className="font-bold text-white">
                    Season {career.lastSeasonSummary.seasonNumber} ({career.lastSeasonSummary.series.toUpperCase()}) Complete — Finished P{career.lastSeasonSummary.finalPosition}
                  </div>
                  <div className="text-[11px] text-amber-200">
                    {career.lastSeasonSummary.outcome === 'champion_promoted'
                      ? `CHAMPION! Automatically promoted to ${career.series.toUpperCase()} (+${career.lastSeasonSummary.superLicenceAwarded} Super Licence pts).`
                      : career.lastSeasonSummary.outcome === 'promoted'
                      ? `Top 3 finish! Promoted to ${career.series.toUpperCase()} (+${career.lastSeasonSummary.superLicenceAwarded} Super Licence pts).`
                      : career.lastSeasonSummary.outcome === 'f1_champion'
                      ? 'FORMULA 1 WORLD CHAMPION! Defend your crown in the next season.'
                      : `Repeating ${career.series.toUpperCase()} for Season ${career.seasonNumber}. Push for Top 3!`}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'overview' && (
            <div className="grid gap-3 md:grid-cols-2">
              {/* Next Race Card */}
              <div className="flex flex-col justify-between rounded-lg border border-white/15 bg-[#121822] p-3.5">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold tracking-widest text-amber-400 uppercase">
                      ROUND {nextEvent.roundNumber} · {nextEvent.formatLabel}
                    </span>
                    <span className="font-telemetry text-[11px] text-slate-400">
                      {nextTrack.lengthKm.toFixed(3)} km
                    </span>
                  </div>
                  <h3 className="mt-1 font-display text-xl font-bold text-white">
                    {nextTrack.grandPrix}
                  </h3>
                  <p className="text-xs text-slate-300">
                    {nextTrack.circuitName} · {nextTrack.city}, {nextTrack.country}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Car: <strong className="text-slate-200">{CAR_SERIES_SPECS[career.series].title}</strong> ({CAR_SERIES_SPECS[career.series].specs})
                  </p>

                  {/* Short vs Full Race Distance */}
                  <div className="mt-3 flex items-center justify-between rounded-md border border-white/10 bg-[#0d121a] px-2.5 py-2 text-xs">
                    <span className="font-semibold text-slate-300">Race Distance</span>
                    <div className="flex rounded bg-[#151c27] p-0.5">
                      <button
                        type="button"
                        onClick={() => onToggleFullLaps(false)}
                        className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-bold ${
                          !career.fullRaceLength ? 'bg-white text-slate-950' : 'text-slate-400'
                        }`}
                      >
                        Quick ({nextEvent.defaultLaps}L)
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleFullLaps(true)}
                        className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-bold ${
                          career.fullRaceLength ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                        }`}
                      >
                        Real ({nextEvent.fullLaps}L)
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="career-start-race-btn"
                  onClick={() => onStartCareerRace(career)}
                  className="mt-4 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-[#dc0700] px-4 py-2 font-display text-base font-bold tracking-wider text-white shadow-lg hover:bg-[#f0130c]"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>RACE ROUND {nextEvent.roundNumber} ({lapsForNextRace} LAPS)</span>
                </button>
              </div>

              {/* Driver Standing + Season-Long Rivals */}
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-white/12 bg-[#121822] p-2.5">
                    <div className="text-[10px] font-bold tracking-wider text-slate-400">POSITION</div>
                    <div className="mt-0.5 font-display text-2xl font-bold text-white">
                      P{playerRank}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/12 bg-[#121822] p-2.5">
                    <div className="text-[10px] font-bold tracking-wider text-slate-400">POINTS</div>
                    <div className="mt-0.5 font-display text-2xl font-bold text-emerald-400">
                      {playerRow?.points ?? 0}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/12 bg-[#121822] p-2.5">
                    <div className="text-[10px] font-bold tracking-wider text-slate-400">WINS / POD</div>
                    <div className="mt-0.5 font-display text-2xl font-bold text-amber-300">
                      {playerRow?.wins ?? 0}/{playerRow?.podiums ?? 0}
                    </div>
                  </div>
                </div>

                {/* Season-Long Rivals */}
                <div className="flex-1 rounded-lg border border-white/12 bg-[#121822] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                    <Flame className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
                    <span>Season-Long Rivals</span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {topRivals.map((rv) => (
                      <div key={rv.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 truncate">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-xs"
                            style={{ backgroundColor: rv.swatchHex }}
                          />
                          <span className="truncate font-semibold text-white">{rv.name}</span>
                          <span className="text-[10px] text-slate-400">{rv.points} pts</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full bg-gradient-to-r from-amber-400 to-red-500"
                              style={{ width: `${Math.max(8, rv.rivalryHeat)}%` }}
                            />
                          </div>
                          <span className="w-7 text-right font-telemetry text-[10px] text-orange-300">
                            {rv.rivalryHeat}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'standings' && (
            <div className="divide-y divide-white/8 rounded-lg border border-white/12 bg-[#121822]">
              {sortedStandings.map((row, idx) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between px-3 py-1.5 text-xs ${
                    row.isPlayer ? 'bg-[#dc0700]/22 font-bold text-white' : 'text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 font-telemetry text-slate-400">P{idx + 1}</span>
                    <span
                      className="h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: row.swatchHex }}
                    />
                    <span>{row.name}</span>
                    <span className="hidden text-[11px] text-slate-400 sm:inline">{row.teamName}</span>
                  </div>
                  <div className="flex items-center gap-3 font-telemetry text-[11px]">
                    {!row.isPlayer && row.rivalryHeat >= 25 && (
                      <span className="text-orange-400">RIVAL {row.rivalryHeat}%</span>
                    )}
                    <span className="text-slate-400">{row.wins}W</span>
                    <span className="w-12 text-right font-bold text-white">{row.points} PTS</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'calendar' && (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {cal.events.map((ev) => {
                const tr = getTrackCatalogEntry(ev.trackSlug);
                const done = ev.index < career.raceIndex;
                const current = ev.index === career.raceIndex;
                return (
                  <div
                    key={ev.index}
                    className={`flex items-center justify-between rounded-md border px-2.5 py-2 text-xs ${
                      current
                        ? 'border-[#dc0700] bg-[#dc0700]/18 text-white'
                        : done
                        ? 'border-emerald-500/25 bg-emerald-500/8 text-slate-400'
                        : 'border-white/10 bg-[#121822] text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="truncate font-semibold">
                        R{ev.roundNumber} · {tr.grandPrix} ({ev.formatLabel})
                      </span>
                    </div>
                    <span className="ml-2 shrink-0 font-telemetry text-[10px]">
                      {done ? 'DONE' : current ? 'NEXT' : `${ev.defaultLaps}L`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/10 bg-[#0b1018] px-4 py-2 text-[11px] text-slate-400">
          <span>Auto-saved locally · Promotion: Top 3 ({career.series.toUpperCase()})</span>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="flex cursor-pointer items-center gap-1 text-slate-400 hover:text-red-400"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset Career</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-red-300">Erase save?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  onResetCareer();
                }}
                className="cursor-pointer rounded bg-red-600 px-2 py-0.5 font-bold text-white"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="cursor-pointer rounded bg-white/10 px-2 py-0.5 text-slate-200"
              >
                No
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
