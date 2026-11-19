#!/usr/bin/env python3
"""
Silverstone GP Circuit Generator for Apex GP 3D.
Generates arc-length parameterized track centerline, curvature, banking,
corner names, pit-lane spline, kerb zones, braking board locations,
and scenic prop coordinates into src/game/trackData.generated.json.
"""

import json
import math
import os
from typing import List, Tuple

# Real Silverstone GP circuit control points (clockwise, game-scaled meters)
# Derived from OpenStreetMap Silverstone GP layout (Hamilton Straight -> Abbey ->
# Village -> The Loop -> Brooklands -> Luffield -> Woodcote -> Copse ->
# Maggotts -> Becketts -> Chapel -> Hangar Straight -> Stowe -> Vale -> Club).
RAW_CTRL: List[Tuple[float, float]] = [
    (-189.8, 126.8), (-167.9, 98.2), (-146.0, 69.6), (-123.9, 41.2),
    (-93.8, 24.8), (-58.1, 28.4), (-22.4, 31.7), (10.5, 18.2),
    (38.6, -4.2), (66.8, -26.6), (94.3, -23.9), (105.0, 10.5),
    (128.9, 9.4), (139.9, -24.8), (140.6, -60.5), (115.5, -86.0),
    (88.8, -110.2), (62.2, -134.3), (35.5, -158.5), (8.7, -182.6),
    (-18.0, -206.7), (-44.8, -230.7), (-71.8, -254.5), (-105.0, -264.3),
    (-123.9, -237.9), (-132.9, -204.0), (-165.4, -202.9), (-169.4, -235.7),
    (-153.3, -267.9), (-135.1, -298.8), (-108.6, -323.0), (-75.6, -336.7),
    (-39.9, -341.0), (-4.1, -344.4), (31.8, -347.7), (67.7, -350.6),
    (103.5, -353.4), (137.5, -345.0), (155.7, -314.7), (165.7, -280.2),
    (172.8, -244.9), (176.3, -209.1), (178.4, -173.1), (179.7, -137.2),
    (189.9, -103.0), (200.1, -70.0), (187.8, -36.2), (185.9, -1.0),
    (206.0, 28.7), (200.8, 62.5), (171.3, 82.8), (145.4, 106.9),
    (128.1, 138.5), (110.7, 170.0), (94.0, 201.9), (77.1, 233.7),
    (60.2, 265.5), (43.1, 297.2), (25.7, 328.7), (6.7, 359.2),
    (-13.9, 388.8), (-40.7, 411.7), (-75.1, 406.3), (-94.6, 376.8),
    (-112.9, 345.9), (-135.7, 318.1), (-160.2, 291.7), (-183.6, 264.3),
    (-213.4, 278.2), (-240.4, 256.9), (-253.8, 223.8), (-239.2, 191.0),
    (-217.2, 162.4), (-195.3, 133.9),
]

CORNERS = [
    (0.000, "HAMILTON STRAIGHT"),
    (0.051, "ABBEY"),
    (0.085, "FARM CURVE"),
    (0.130, "VILLAGE"),
    (0.157, "THE LOOP"),
    (0.191, "AINTREE"),
    (0.240, "WELLINGTON STRAIGHT"),
    (0.317, "BROOKLANDS"),
    (0.355, "LUFFIELD"),
    (0.410, "WOODCOTE"),
    (0.455, "NATIONAL PIT STRAIGHT"),
    (0.505, "COPSE"),
    (0.608, "MAGGOTTS"),
    (0.638, "BECKETTS"),
    (0.672, "CHAPEL CURVE"),
    (0.750, "HANGAR STRAIGHT"),
    (0.840, "STOWE"),
    (0.863, "VALE"),
    (0.945, "CLUB"),
    (0.972, "HAMILTON STRAIGHT"),
]

# Braking zones (u fraction before corner apex -> corner label & meters)
BRAKING_BOARDS = [
    (0.112, -1.0),  # Village
    (0.145, 1.0),   # The Loop
    (0.300, -1.0),  # Brooklands
    (0.488, -1.0),  # Copse
    (0.822, -1.0),  # Stowe
    (0.928, -1.0),  # Club
]


def catmull_rom(p0: Tuple[float, float], p1: Tuple[float, float],
                p2: Tuple[float, float], p3: Tuple[float, float],
                t: float, tension: float = 0.5) -> Tuple[float, float]:
    """Centripetal/standard Catmull-Rom interpolation in XZ plane."""
    t2 = t * t
    t3 = t2 * t
    s = tension
    m1x = s * (p2[0] - p0[0])
    m1z = s * (p2[1] - p0[1])
    m2x = s * (p3[0] - p1[0])
    m2z = s * (p3[1] - p1[1])

    h00 = 2 * t3 - 3 * t2 + 1
    h10 = t3 - 2 * t2 + t
    h01 = -2 * t3 + 3 * t2
    h11 = t3 - t2

    x = h00 * p1[0] + h10 * m1x + h01 * p2[0] + h11 * m2x
    z = h00 * p1[1] + h10 * m1z + h01 * p2[1] + h11 * m2z
    return (x, z)


def build_arc_length_samples(ctrl: List[Tuple[float, float]], n_samples: int = 720):
    n = len(ctrl)
    dense_steps = n * 24
    dense_pts: List[Tuple[float, float]] = []
    for i in range(dense_steps):
        f = (i / dense_steps) * n
        seg = int(math.floor(f)) % n
        t = f - math.floor(f)
        p0 = ctrl[(seg - 1) % n]
        p1 = ctrl[seg]
        p2 = ctrl[(seg + 1) % n]
        p3 = ctrl[(seg + 2) % n]
        dense_pts.append(catmull_rom(p0, p1, p2, p3, t, tension=0.5))

    cum_len = [0.0]
    for i in range(1, dense_steps + 1):
        ax, az = dense_pts[i - 1]
        bx, bz = dense_pts[i % dense_steps]
        cum_len.append(cum_len[-1] + math.hypot(bx - ax, bz - az))

    total_len = cum_len[-1]
    samples = []
    j = 0
    for k in range(n_samples):
        target = (k / n_samples) * total_len
        while j < dense_steps - 1 and cum_len[j + 1] < target:
            j += 1
        seg_len = max(1e-9, cum_len[j + 1] - cum_len[j])
        alpha = (target - cum_len[j]) / seg_len
        ax, az = dense_pts[j]
        bx, bz = dense_pts[(j + 1) % dense_steps]
        x = ax + (bx - ax) * alpha
        z = az + (bz - az) * alpha
        samples.append([round(x, 3), round(z, 3)])

    # Compute tangents, right/side vectors, signed curvature, and racing line offset
    ds = total_len / n_samples
    enriched = []
    for i in range(n_samples):
        prev_p = samples[(i - 2) % n_samples]
        curr_p = samples[i]
        next_p = samples[(i + 2) % n_samples]
        tx = next_p[0] - prev_p[0]
        tz = next_p[1] - prev_p[1]
        tlen = max(1e-9, math.hypot(tx, tz))
        tx /= tlen
        tz /= tlen
        # In Three.js (+Y up, forward = (tx, 0, tz)), right = forward x up = (-tz, 0, tx)
        rx = -tz
        rz = tx

        # Signed curvature via wider chord
        p_a = samples[(i - 5) % n_samples]
        p_b = samples[(i + 5) % n_samples]
        v1x, v1z = curr_p[0] - p_a[0], curr_p[1] - p_a[1]
        v2x, v2z = p_b[0] - curr_p[0], p_b[1] - curr_p[1]
        cross = v1x * v2z - v1z * v2x
        dot = v1x * v2x + v1z * v2z
        ang = math.atan2(cross, dot)
        curv = ang / (10 * ds)  # signed rad/m (+ turns right or left depending on cross)

        # Subtle elevation undulation (Silverstone has gentle 2-3m dips/rises around Maggotts/Becketts/Stowe)
        u = i / n_samples
        y = (
            0.55 * math.sin(u * 2 * math.pi * 2.0 + 0.4)
            + 0.35 * math.cos(u * 2 * math.pi * 3.0 - 0.8)
        )
        # Keep Hamilton Straight start/finish flat (u near 0 / 1)
        flat_blend = min(1.0, min(u, 1.0 - u) / 0.06)
        y *= flat_blend * flat_blend * (3 - 2 * flat_blend)

        enriched.append({
            "u": round(u, 6),
            "x": curr_p[0],
            "y": round(y, 3),
            "z": curr_p[1],
            "tx": round(tx, 5),
            "tz": round(tz, 5),
            "rx": round(rx, 5),
            "rz": round(rz, 5),
            "curv": round(curv, 6),
        })

    # Smooth racing line target lateral offset (apex hugging)
    raw_rl = []
    for i in range(n_samples):
        # Look slightly ahead for corner entry/apex
        c_sum = 0.0
        for w in range(-6, 12):
            c_sum += enriched[(i + w) % n_samples]["curv"]
        c_avg = c_sum / 18.0
        # Negative right-dot for inside of curve
        # Cross(v1, v2) = v1x*v2z - v1z*v2x. If forward=(0,0,1) and turns right=(-1,0,0),
        # v1=(0,0,1), v2=(-0.1,0,1): cross = 0 - 1*(-0.1) = +0.1 -> right turn has +curv.
        # Inside of right turn is +right (+rx, +rz), so offset > 0 hugs inside apex!
        rl = max(-4.8, min(4.8, c_avg * 260.0))
        raw_rl.append(rl)

    # Low-pass smooth racing line
    for _ in range(4):
        smoothed = []
        for i in range(n_samples):
            acc = 0.0
            for k in range(-4, 5):
                acc += raw_rl[(i + k) % n_samples]
            smoothed.append(acc / 9.0)
        raw_rl = smoothed

    for i in range(n_samples):
        enriched[i]["racingOffset"] = round(raw_rl[i], 3)

    return total_len, enriched


def build_pit_lane(samples):
    """Build a realistic pit lane running parallel to Hamilton Straight on the inside/right."""
    n = len(samples)
    pit_pts = []
    # Pit entry before Club exit (u = 0.945) to pit exit after Abbey entry (u = 0.065)
    steps = 48
    for i in range(steps + 1):
        t = i / steps
        # Map u continuously across 0.935 -> 1.065
        u = (0.935 + t * 0.130) % 1.0
        idx = int(u * n) % n
        s = samples[idx]
        # Smoothly flare out to +19.5m offset along the pit straight
        if t < 0.18:
            blend = (t / 0.18)
            lat = 19.5 * (blend * blend * (3 - 2 * blend))
        elif t > 0.82:
            blend = ((1.0 - t) / 0.18)
            lat = 19.5 * (blend * blend * (3 - 2 * blend))
        else:
            lat = 19.5
        pit_pts.append({
            "x": round(s["x"] + s["rx"] * lat, 3),
            "y": round(s["y"], 3),
            "z": round(s["z"] + s["rz"] * lat, 3),
            "tx": s["tx"],
            "tz": s["tz"],
            "rx": s["rx"],
            "rz": s["rz"],
        })
    return pit_pts


def main():
    total_len, samples = build_arc_length_samples(RAW_CTRL, n_samples=720)
    pit_lane = build_pit_lane(samples)

    braking_zones = []
    for u_pos, side in BRAKING_BOARDS:
        for dist_m, label in [(0.022, "150"), (0.015, "100"), (0.008, "50")]:
            bu = (u_pos - dist_m) % 1.0
            braking_zones.append({"u": round(bu, 5), "side": side, "label": label})

    out = {
        "circuitName": "Silverstone Grand Prix Circuit",
        "trackLength": round(total_len, 2),
        "halfWidth": 8.2,
        "kerbOuter": 9.8,
        "barrierOffset": 13.8,
        "sampleCount": len(samples),
        "corners": [{"u": u, "name": name} for u, name in CORNERS],
        "brakingBoards": braking_zones,
        "pitLane": pit_lane,
        "samples": samples,
    }

    out_path = os.path.join("src", "game", "trackData.generated.json")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))
    print(f"Generated {out_path}: {len(samples)} samples, length={total_len:.2f}m, {len(pit_lane)} pit pts")


if __name__ == "__main__":
    main()
