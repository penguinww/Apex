# APEX GP — Massive Update Plan: 22 AI Rivals, 24 Real Tracks, F4 → F1 Career

**Game:** APEX GP 3D Rework (artifact slug `f1-game-rework`, Three.js browser game)
**Status:** PLAN ONLY — nothing here is built yet. This chart is the blueprint for the update.
**Researched:** 17 November 2026 (2026 season is in progress, so dates/results are as of research date)

---

## 1. What this update adds

1. **22 AI rivals** — the real 2026 Formula 1 grid (names, teams, car numbers).
2. **All 24 real 2026 F1 tracks** — real circuit lengths and real lap counts (+ Sepang as a bonus 25th).
3. **Career mode** — start in F4, climb F4 → F3 → F2 → F1, exactly like the real driver ladder, with promotion rules, points and different cars per series.

---

## 2. The 24 real tracks (2026 Formula 1 calendar)

Original 2026 calendar as announced (24 races, March–December). Lap counts follow the FIA rule: the fewest complete laps over 305 km (Monaco is the exception at ~260 km).

| # | Grand Prix | Circuit | City / Country | Length (km) | Laps | 2026 date |
|---|---|---|---|---|---|---|
| 1 | Australian GP | Albert Park Circuit | Melbourne, Australia | 5.278 | 58 | 6–8 Mar |
| 2 | Chinese GP | Shanghai International Circuit | Shanghai, China | 5.451 | 56 | 13–15 Mar |
| 3 | Japanese GP | Suzuka International Racing Course | Suzuka, Japan | 5.807 | 53 | 27–29 Mar |
| 4 | Bahrain GP | Bahrain International Circuit | Sakhir, Bahrain | 5.412 | 57 | 10–12 Apr |
| 5 | Saudi Arabian GP | Jeddah Corniche Circuit | Jeddah, Saudi Arabia | 6.174 | 50 | 17–19 Apr |
| 6 | Miami GP | Miami International Autodrome | Miami, USA | 5.412 | 57 | 1–3 May |
| 7 | Canadian GP | Circuit Gilles Villeneuve | Montreal, Canada | 4.361 | 70 | 22–24 May |
| 8 | Monaco GP | Circuit de Monaco | Monte Carlo, Monaco | 3.337 | 78 | 5–7 Jun |
| 9 | Spanish GP | Circuit de Barcelona-Catalunya | Barcelona, Spain | 4.657 | 66 | 12–14 Jun |
| 10 | Austrian GP | Red Bull Ring | Spielberg, Austria | 4.318 | 71 | 26–28 Jun |
| 11 | British GP | Silverstone Circuit | Silverstone, UK | 5.891 | 52 | 3–5 Jul |
| 12 | Belgian GP | Circuit de Spa-Francorchamps | Spa, Belgium | 7.004 | 44 | 17–19 Jul |
| 13 | Hungarian GP | Hungaroring | Budapest, Hungary | 4.381 | 70 | 24–26 Jul |
| 14 | Dutch GP | Circuit Zandvoort | Zandvoort, Netherlands | 4.259 | 72 | 28–30 Aug |
| 15 | Italian GP | Autodromo Nazionale Monza | Monza, Italy | 5.793 | 53 | 4–6 Sep |
| 16 | Madrid GP | Madring (Circuito IFEMA Madrid) | Madrid, Spain | 5.416 | 57 | 11–13 Sep |
| 17 | Azerbaijan GP | Baku City Circuit | Baku, Azerbaijan | 6.003 | 51 | 25–27 Sep |
| 18 | Singapore GP | Marina Bay Street Circuit | Singapore | 4.927 | 62 | 2–4 Oct |
| 19 | United States GP | Circuit of the Americas | Austin, USA | 5.513 | 56 | 23–25 Oct |
| 20 | Mexico City GP | Autódromo Hermanos Rodríguez | Mexico City, Mexico | 4.304 | 71 | 30 Oct–1 Nov |
| 21 | São Paulo GP | Autódromo José Carlos Pace (Interlagos) | São Paulo, Brazil | 4.309 | 71 | 6–8 Nov |
| 22 | Las Vegas GP | Las Vegas Strip Circuit | Las Vegas, USA | 6.201 | 50 | 19–21 Nov |
| 23 | Qatar GP | Lusail International Circuit | Lusail, Qatar | 5.419 | 57 | 27–29 Nov |
| 24 | Abu Dhabi GP | Yas Marina Circuit | Yas Marina, UAE | 5.281 | 58 | 4–6 Dec |

**Bonus track 25 — Sepang International Circuit, Malaysia (5.543 km, 56 laps).** Why: the 2026 season was disrupted mid-year by the Iran war — the Saudi Arabian GP was cancelled and the Bahrain GP was postponed and relocated to Sepang. The game uses the original 24-track calendar above, and Sepang is included as a bonus track so the game still has "24+" real tracks.

**Notes for the build:**
- Two Spanish rounds in 2026: Barcelona keeps the "Spanish GP" name (round 9) and Madrid is the "Madrid GP" (round 16) on the brand-new Madring (5.416 km, 22 corners, semi-urban: part permanent track, part public roads).
- Imola (Emilia-Romagna GP) is NOT on the 2026 calendar — it was dropped to make room for Madrid. Do not include it in the 24.
- Sprint weekends in 2026: China, Miami, Canada, Britain, Netherlands, Singapore (6 sprints). Career mode can skip sprints in v1 and add them later.
- The current game already has a Silverstone-style track (2.62 km, scaled down). This update replaces it with the real 5.891 km Silverstone layout and adds the other 23.

---

## 3. The 22 AI rivals (real 2026 F1 grid)

### ⚠️ Reality check — the grid is bigger than the old "20 cars" idea
The real 2026 grid has **22 cars (11 teams × 2 drivers)**, not 20. Cadillac joined as the 11th team in 2026 (first 11-team grid since 2016), and Audi entered as a works team (ex-Sauber). So **22 AI rivals + the player = 23 cars on track — one more than a real 2026 grid**. That is the user's choice and the plan follows it: the 22 rivals below are exactly the real 2026 grid, and the player is a 23rd car (an extra entry). If the player ever wants a 100% real grid, drop one rival (21 rivals = 22 cars).

### The 22 rivals

| # | Driver | Team | Car no. | Power unit | Skill tier* |
|---|---|---|---|---|---|
| 1 | Max Verstappen | Red Bull Racing | 3 | Red Bull Ford | S |
| 2 | Lando Norris | McLaren | 1 | Mercedes | S |
| 3 | Andrea Kimi Antonelli | Mercedes | 12 | Mercedes | S |
| 4 | George Russell | Mercedes | 63 | Mercedes | S |
| 5 | Charles Leclerc | Ferrari | 16 | Ferrari | S |
| 6 | Oscar Piastri | McLaren | 81 | Mercedes | A |
| 7 | Lewis Hamilton | Ferrari | 44 | Ferrari | A |
| 8 | Isack Hadjar | Red Bull Racing | 6 | Red Bull Ford | A |
| 9 | Alex Albon | Williams | 23 | Mercedes | A |
| 10 | Carlos Sainz | Williams | 55 | Mercedes | A |
| 11 | Fernando Alonso | Aston Martin | 14 | Honda | B |
| 12 | Pierre Gasly | Alpine | 10 | Mercedes | B |
| 13 | Esteban Ocon | Haas | 31 | Ferrari | B |
| 14 | Oliver Bearman | Haas | 87 | Ferrari | B |
| 15 | Nico Hülkenberg | Audi | 27 | Audi | B |
| 16 | Liam Lawson | Racing Bulls | 30 | Red Bull Ford | B |
| 17 | Lance Stroll | Aston Martin | 18 | Honda | C |
| 18 | Franco Colapinto | Alpine | 43 | Mercedes | C |
| 19 | Gabriel Bortoleto | Audi | 5 | Audi | C |
| 20 | Arvid Lindblad | Racing Bulls | 41 | Red Bull Ford | C |
| 21 | Valtteri Bottas | Cadillac | 77 | Ferrari | C |
| 22 | Sergio Pérez | Cadillac | 11 | Ferrari | C |

\* Skill tiers are a **game-balance choice** (S ≈ 0.97–1.00 pace, A ≈ 0.93–0.96, B ≈ 0.88–0.92, C ≈ 0.82–0.87), not the official standings. Each driver also gets a small per-race random form swing (±0.02) so results vary.

**Teams (11):** McLaren-Mercedes, Mercedes, Red Bull-Ford, Ferrari, Williams-Mercedes, Racing Bulls-Ford, Aston Martin-Honda, Haas-Ferrari, Audi, Alpine-Mercedes, Cadillac-Ferrari.
**Team colours for liveries:** McLaren papaya, Mercedes silver/black, Red Bull dark blue/yellow, Ferrari red, Williams blue, Racing Bulls white/blue, Aston Martin green, Haas white/red/black, Audi silver/red, Alpine blue/pink, Cadillac black/white.

**Rival behaviour (what the AI must do):** same physics as the player (one shared step function), racing line (out-in-out), corner speed from grip + downforce, braking/acceleration limits, pure-pursuit steering, overtaking (pick a free side, keep a following gap), defending, DRS on straights, mistakes (rare lock-ups / off-track moments, more for C-tier), and pit stops in longer races. Claude already proved this works: in his test, all 5 AI finished 3 laps with best laps 1:26–1:38.

---

## 4. Career mode — F4 → F3 → F2 → F1

The real ladder (FIA Global Pathway): karting → **F4 (age ~15, first single-seater)** → Formula Regional → **F3 (runs on F1 weekends)** → **F2 (final step, closest to F1)** → **F1**. Each step is faster, harder and more expensive; only a handful reach the top. To race in F1 a driver needs an FIA Super Licence: **40 Super Licence points across the previous 3 seasons**. F2 title = 40 points, F3 title = 30 points, F4 title = 12 points.

### Season structure (game version — mirrors real life)

| Series | Rounds | Races | Race format | Tracks used | Car |
|---|---|---|---|---|---|
| **F4** | 7 | 21 (3 per round) | 3 short races, no pit stops | 7 F1 tracks (Melbourne, Barcelona, Spielberg, Silverstone, Spa, Monza, Zandvoort) | 180 hp, ~240 km/h |
| **F3** | 10 | 20 (2 per round: Sprint + Feature) | Sprint Sat (short) + Feature Sun (longer), no pit stops | 10 F1 tracks (Melbourne, Monaco, Barcelona, Spielberg, Silverstone, Spa, Budapest, Monza, Madrid + Bahrain) | 380 hp, ~300 km/h |
| **F2** | 14 | 28 (2 per round: Sprint + Feature) | Sprint Sat + Feature Sun with mandatory pit stop | 14 F1 tracks (Melbourne, Miami, Montreal, Monaco, Barcelona, Spielberg, Silverstone, Spa, Budapest, Monza, Madrid, Baku, Lusail, Yas Marina) | 620 hp, ~335 km/h |
| **F1** | 24 | 24 (1 per round) | Full Grand Prix | All 24 tracks (§2) | ~1000 hp, ~345 km/h |

Real-life cross-check: F2 2026 is genuinely 14 rounds / 28 races; F3 2026 is 10 rounds / 20 races (9 rounds / 19 races after the Bahrain round was cancelled mid-season); F4 is national series (e.g. Italian F4: 7 rounds / 21 races) — the game uses the Italian F4 shape.

### Promotion / relegation rules (game version, based on real rules)

- **F4 → F3:** finish **top 3** in the championship → promoted. Champion is auto-promoted.
- **F3 → F2:** finish **top 3** → promoted. **Champion must move up** — a real rule: an F3 champion may not return to F3.
- **F2 → F1:** finish **top 3** → offered an F1 seat. **Champion must leave F2** — a real rule: an F2 champion may not return to F2.
- **F1:** no relegation. You stay in F1 and chase the World Championship across multiple seasons. (Optional v2: finish bottom 3 two seasons running and your seat is at risk.)
- **Super Licence points:** shown on the career screen. Win F2 = 40 points = F1-eligible. Win F3 = 30 (still short — you need F2 results too). This is how the game explains *why* you must climb every step.
- **If you don't get promoted:** you repeat the season in the same series (one more year). In real life, staying more than 2 seasons in one step is read as a bad sign — the game shows a "2 seasons left" hint.
- **Points system (all series):** F1 style 25-18-15-12-10-8-6-4-2-1 for the top 10; F2/F3 sprints pay fewer points (top 8: 10-8-6-5-4-3-2-1) like real life; +1 point for fastest lap if in the top 10.

### Race length (phone-friendly)
Real lap counts (44–78 laps) are far too long for a phone game. Career races default to **short races: 3 laps (F4/F3/F2), 5 laps (F1)** so a season can actually be finished. A "Full race" option uses the real lap counts from §2 for players who want it.

### Career screen & saving
- Career hub: driver name, current series, season, standings table, Super Licence points, next race, team.
- Save: career progress in `localStorage` (survives reloads; no account needed).
- Starting point: the player creates a driver, picks a team colour, starts in F4 round 1 at Melbourne.

---

## 5. How the cars differ per series (physics parameter sets)

Claude's physics engine (`f1-physics.js`) is parameter-driven — one shared step function, one `CAR` config per car. Each series is therefore **one parameter set**, not a new engine. Same for AI: every rival uses the same step function with its own skill factor.

| | F4 | F3 | F2 | F1 (2026 regs) |
|---|---|---|---|---|
| Engine | 1.4L turbo, 180 hp | 3.4L V6, 380 hp | 3.4L V6 turbo, 620 hp | 1.6L V6 hybrid, ~1000 hp |
| Weight | ~570 kg | ~673 kg | ~795 kg | ~768 kg |
| Top speed | ~240 km/h (67 m/s) | ~300 km/h (83 m/s) | ~335 km/h (93 m/s) | ~345 km/h (96 m/s) |
| Downforce | Low | Medium | High | Very high + active aero |
| Grip | Low (narrow tyres) | Medium | High | Very high |
| DRS | No | Yes | Yes | Yes |
| ERS boost | No | No | No | Yes (overtake mode) |
| Pit stops | No | No | Yes (Feature race) | Yes (long races) |
| Tyre wear | Low | Medium | High | High |

---

## 6. Implementation phases (in order)

### Phase 0 — Controls fix (already underway, NOT part of this plan)
Fix the mobile touch controls in rotation mode (visibility gate + sideways layout). Repair already started. Everything below waits for this to finish.

### Phase 1 — Track data for all 24 tracks (+ Sepang)
- **Owner:** ChatGPT (career/track-data job).
- **Input:** the §2 table; real circuit centreline data.
- **Output:** `assets/tracks/<slug>.json` × 25 files. Each file: centreline resampled to ~400–500 points (same format as the current `assets/track-data.json`, 432 samples for Silverstone), plus corner names, DRS zones, pit-lane entry/exit, start/finish position.
- **Method:** real centreline data from **OpenStreetMap** (Overpass API, `highway=raceway` / circuit relations) — the same method the old game already used for Silverstone. Simplify/resample in Python. Where OSM is weak, use the open **bacinger/f1-circuits** dataset (MIT licence) or trace the official F1 track map. Madring is new (2026) — use the official Madring map / bacinger dataset, not OSM alone.
- **Note:** track data is the long pole of this update — 25 files. Do it in batches (Europe first, then flyaways, then street circuits).

### Phase 2 — 22 AI rivals and their behaviour
- **Owner:** Claude (focused requests only — strict free limits).
- **Input:** Claude's existing `f1-physics.js` + `silverstone-track.js`; the §3 rivals table; the §5 series parameter sets.
- **Output:** `assets/drivers.json` (22 rivals: name, team, number, colour, skill tier); AI pace/skill model (tier + form swing); overtaking/defending logic; DRS logic; mistake model; pit-stop logic; per-series parameter sets (`assets/cars/f4.json`, `f3.json`, `f2.json`, `f1.json`).
- **Note:** Claude already proved the AI works (5 rivals, 3 laps, best laps 1:26–1:38). This phase scales 5 → 22 and adds racecraft. Keep Claude to **one focused request per deliverable** — no small talk, no repeat tweaks.

### Phase 3 — Career mode logic
- **Owner:** ChatGPT.
- **Input:** §4 structure; §2 and §3 tables; Claude's race-logic format (lap/sector timing, positions, results table).
- **Output:** `src/career.js` (career state machine: series → season → round → race; points; promotion checks; Super Licence points; save/load via localStorage); `src/seasons.json` (calendars per series from §4); career hub UI (standings, next race, licence points).
- **Rules to encode:** promotion top-3, champion-must-move-up (F3/F2), F2 champion = 40 licence points, repeat-season if not promoted.

### Phase 4 — Visuals for tracks and cars
- **Owner:** Gemini (AI Studio).
- **Input:** the 25 track-data JSON files; the §3 team colours; reference look of each circuit (street vs permanent).
- **Output:** per-track environment builders (scenery kits, not 24 bespoke models): 3 kits — **permanent** (grandstands, run-off, trees), **street** (barriers, walls, buildings, no run-off), **night** (floodlights: Singapore, Las Vegas, Qatar, Abu Dhabi, Jeddah); 11 team liveries + 4 series car models (F4/F3/F2/F1 shapes differ: F1 widest with halo + big wings, F4 smallest/simplest); sky/lighting per location.
- **Note:** Gemini already delivered the Silverstone visuals ("Apex GP — Silverstone 3D", AI Studio preview: https://aistudio.google.com/u/2/apps/52a91376-1087-410e-8a8b-7141e0df843b?showPreview=true — real F1 car GLB, Silverstone environment, scenery, sky/lighting, camera presets, 5 liveries; visuals-only, not playable). Reuse that as the base kit; this phase extends it to 24 tracks, it does not start from zero.
- **Performance rule:** shared procedural building blocks, not 24 unique heavy models — the game must still run on a phone (the current game already auto-scales quality to the GPU).

### Phase 5 — Merge and testing (Muse)
- **Owner:** Muse.
- **Input:** all outputs from Phases 1–4; the existing artifact merge points (`window.APEX_GAME`, `APEX_Physics.step`, world build functions).
- **Output:** one merged game in the `f1-game-rework` artifact: career hub + 25 tracks + 22 rivals + 4 series cars; verified by **real browser drive-checks** (the audit sandbox cannot load the Three.js CDN, so drive the game in a live browser: start a race in each series, check controls, check a full race completes, check promotion triggers).
- **Order inside the merge:** track data first → rivals → career → visuals last (visuals are the easiest to swap without breaking logic).

### Phase 6 — Polish and delivery
- Final drive-check on a phone viewport (portrait + rotated), difficulty picker, results/standings screens, career save test, then deliver the updated game card to ANSH.

---

## 7. Which AI does what

| AI | Job | Input it needs | Output |
|---|---|---|---|
| **Gemini (AI Studio)** | 3D visuals + track environments (§ Phase 4) | 25 track-data JSON files; team colours (§3); Silverstone visuals already delivered as the base kit | Per-track environment builders (3 kits), 11 liveries, 4 series car models, sky/lighting |
| **Claude** | Driving physics + AI rival behaviour (§ Phase 2) | Existing `f1-physics.js` + `silverstone-track.js`; §3 rivals table; §5 series targets | `drivers.json`, AI pace/skill/overtaking/DRS/pit logic, 4 series parameter sets. **Focused requests only — strict free limits, one request per deliverable.** |
| **ChatGPT** | Career mode logic + track data (§ Phase 1 + 3) | §2 calendar table; OSM centreline data; §4 career structure | 25 track JSON files, `career.js`, `seasons.json`, career hub UI |
| **Muse** | Merging + testing (§ Phase 5 + 6) | All outputs above; artifact merge points | One merged playable game, browser drive-checks, delivery |
| **Backups (if any AI hits limits)** | DeepSeek (free, strong at coding) and Kimi K2 (free, agentic coding) | Same inputs as the job they cover | Cover ChatGPT's track-data/career work first; never Claude's physics (Claude's engine is already the base) |

**How the AIs get their inputs:** each AI is given its own brief + the files it needs (track JSONs, physics files, this plan's tables). No AI is asked to do another AI's job. Claude is used the least (only the hard physics/AI work) because its free plan is the most limited.

---

## 8. Data and files needed

**New files:**
- `assets/tracks/*.json` × 25 — centreline + corners + DRS + pit lane per track
- `assets/cars/f4.json`, `f3.json`, `f2.json`, `f1.json` — physics parameter sets per series
- `assets/drivers.json` — 22 rivals
- `src/seasons.json` — calendars per series (F4 7 rounds, F3 10, F2 14, F1 24)
- `src/career.js` — career state machine, points, promotion, save/load
- `src/ai.js` — rival behaviour (skill, overtaking, DRS, mistakes, pits)
- `src/tracks/` — environment builders (3 kits: permanent / street / night)

**Already have (reuse, don't rebuild):**
- Base game artifact `f1-game-rework` (3 laps, Silverstone-style, 5 rivals, HUD, touch + keyboard, rotate button)
- Claude's `f1-physics.js` + `silverstone-track.js` (in the Claude chat: https://claude.ai/chat/fd680d57-5a09-41a4-bc0a-900d11209768; preview: https://claude.ai/artifact/M66htLSr7ayLjE7XPpnpuh)
- Gemini's Silverstone visuals (AI Studio: https://aistudio.google.com/u/2/apps/52a91376-1087-410e-8a8b-7141e0df843b?showPreview=true)
- Current `assets/track-data.json` format (432 samples) — the template for all 25 track files

**Data sources:** OpenStreetMap (Overpass API) for centrelines; bacinger/f1-circuits (MIT) as fallback; official F1 track maps for Madring; formula1.com / Wikipedia 2026 calendar for dates, lengths, laps; FIA F2/F3 calendars for junior rounds.

---

## 9. Risks and honest notes

- **Size/time:** this is the biggest update yet — 25 tracks and a 4-series career. Track data (Phase 1) is the long pole; do it in batches and merge early (Silverstone + 5 tracks first, then the rest) so there is always a playable game.
- **Phone performance:** 23 cars on track is heavy. Keep AI cheap (same step function, no per-car raycasts), cap visible car detail by distance, keep the existing GPU quality scaler.
- **23 cars, not 22:** 22 rivals + player is one more than the real 2026 grid (see §3). The user's call; the plan follows it.
- **2026 calendar changed mid-season** (Saudi cancelled, Bahrain → Sepang). The game uses the original 24 + Sepang bonus, so it is not affected by the change.
- **F3's Bahrain round was cancelled** in real life (9 rounds / 19 races); the game keeps the original 10-round F3 calendar for a clean season.
- **Claude's free limits** are the tightest constraint on Phase 2 — one focused request per deliverable, no rework loops.
- **No live drive-check has ever passed for the 3D game** in the audit sandbox (Three.js CDN blocked there). Phase 5 must drive-check in a real browser.

---

## Sources (researched 17 Nov 2026)
- formula1.com — 2026 F1 calendar (24 races, Madrid joins, Imola dropped, 6 sprints)
- Wikipedia — 2026 Formula One World Championship (22-car grid, 11 teams, Cadillac + Audi entries, Saudi cancellation, Bahrain → Sepang)
- RacingNews365 — 2026 confirmed driver line-ups (grid expands to 22 cars)
- FIA — 2026 sporting calendars (F1/F2/F3, amended 26 Mar 2026)
- FIA Formula 2 — 2026 calendar: 14 rounds, 28 races, 11 teams, 22 drivers
- FIA Formula 3 — 2026 calendar: 10 rounds, 20 races (9 rounds / 19 after Bahrain cancellation)
- F1 Chronicle / Madring guides — Madring 5.416 km, 22 corners, 57 laps
- FIA Super Licence regulations — 40 points, F2 title = 40, F3 title = 30
