#!/usr/bin/env python3
"""
Phase 4 Track Data Generator for Apex GP 3D.
Generates 25 arc-length parameterized circuit JSON files in public/assets/tracks/<slug>.json
(24 real 2026 F1 tracks + Bonus #25 Sepang; NO Imola) plus the default
src/game/trackData.generated.json (real 5.891 km Silverstone).

Each output JSON matches the Phase 1 track-data schema (~440 samples,
real meter length, corner names, DRS zones, pit-lane entry/exit, startLineU,
brakingBoards, pitLane ribbon, and isPlaceholder: true) so real Phase 1 files
can drop straight in later without code changes.
"""

import json
import math
import os
from typing import Dict, List, Optional, Tuple


# Handcrafted, non-intersecting circuit polygons (in arbitrary local XY before
# uniform scaling to each circuit's exact real meter length).
# Coordinates follow recognizable F1 circuit shapes with start/finish along a
# clean straight near index 0 -> end.

def silverstone_ctrl() -> List[Tuple[float, float]]:
    # Real Silverstone GP layout (clockwise): Hamilton Straight -> Abbey -> Village ->
    # The Loop -> Brooklands -> Luffield -> Woodcote -> Copse -> Maggotts/Becketts/Chapel ->
    # Hangar Straight -> Stowe -> Vale -> Club
    return [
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


def melbourne_ctrl() -> List[Tuple[float, float]]:
    # Albert Park: Pit straight -> T1-T2 chicane -> T3 -> Lakeside sweeping curves -> T9-T10 fast chicane -> T11-T14 -> Prost
    return [
        (0, 0), (0, 120), (0, 240), (26, 295), (65, 290), (88, 255),
        (135, 270), (220, 295), (305, 295), (355, 260), (365, 205),
        (330, 165), (310, 115), (340, 65), (365, 10), (350, -60),
        (300, -110), (240, -130), (195, -165), (150, -170), (125, -135),
        (100, -105), (50, -125), (15, -105), (0, -60),
    ]


def shanghai_ctrl() -> List[Tuple[float, float]]:
    # Shanghai: Long straight -> snail T1-T3 spiral -> T4 left -> hairpin T6 -> fast S-curves -> 1.17km back straight -> T14 hairpin
    return [
        (0, 0), (0, 140), (0, 275), (48, 345), (140, 345), (195, 285),
        (175, 215), (120, 225), (95, 185), (145, 140), (235, 130),
        (295, 175), (320, 240), (380, 245), (430, 200), (435, 125),
        (395, 75), (370, 20), (385, -50), (335, -95), (250, -105),
        (145, -108), (50, -112), (-25, -115), (-50, -70), (-15, -35),
        (0, -25),
    ]


def suzuka_ctrl() -> List[Tuple[float, float]]:
    # Suzuka authentic figure-8: Main straight -> T1-T2 -> S-curves -> Dunlop -> Degner 1 & 2 ->
    # UNDER crossover at (165, -80) going SW -> Hairpin -> Spoon Curve (clockwise south loop) ->
    # Back Straight going NW OVER crossover at (165, -80) -> 130R -> Casio -> Main
    return [
        (0, 0), (0, 130), (0, 255), (42, 300), (96, 282), (112, 232),
        (82, 192), (116, 152), (148, 114), (132, 68), (186, 48),
        (218, 14), (196, -34), (165, -80), (132, -128), (112, -184),
        (136, -242), (192, -284), (264, -304), (328, -282), (348, -228),
        (312, -176), (254, -142), (206, -110), (165, -80), (124, -46),
        (86, -12), (52, -38), (28, -82), (12, -118), (-24, -106),
        (-14, -54), (0, -22),
    ]


def bahrain_ctrl() -> List[Tuple[float, float]]:
    # Sakhir: Long pit straight -> T1 hairpin -> T4 hairpin -> T5-T7 esses -> T8 hairpin -> T10 hairpin -> back straight -> T13 -> T14
    return [
        (0, 0), (0, 150), (0, 300), (35, 345), (75, 310), (70, 240),
        (135, 220), (210, 240), (255, 210), (225, 165), (170, 160),
        (160, 120), (200, 95), (250, 110), (290, 75), (275, 20),
        (220, -15), (255, -55), (315, -70), (345, -115), (295, -150),
        (205, -135), (115, -110), (40, -120), (-15, -80), (0, -30),
    ]


def jeddah_ctrl() -> List[Tuple[float, float]]:
    # Jeddah Corniche: Ultra-fast long sweeping coastal corridor along Red Sea
    return [
        (0, 0), (0, 160), (0, 320), (-30, 365), (20, 395), (60, 440),
        (40, 500), (70, 560), (50, 625), (90, 675), (65, 735),
        (30, 775), (-15, 745), (-20, 680), (-45, 620), (-25, 550),
        (-55, 480), (-35, 410), (-65, 340), (-45, 260), (-70, 180),
        (-50, 95), (-75, 20), (-50, -65), (-15, -100), (15, -60),
    ]


def miami_ctrl() -> List[Tuple[float, float]]:
    # Miami International Autodrome: Long straights around Hard Rock Stadium + technical complex
    return [
        (0, 0), (0, 145), (0, 275), (-45, 315), (-115, 305), (-170, 260),
        (-225, 265), (-265, 230), (-240, 180), (-180, 175), (-155, 130),
        (-190, 85), (-235, 55), (-265, 5), (-245, -45), (-195, -55),
        (-160, -100), (-90, -115), (15, -115), (120, -115), (210, -110),
        (235, -70), (175, -45), (95, -40), (20, -45), (0, -15),
    ]


def montreal_ctrl() -> List[Tuple[float, float]]:
    # Circuit Gilles Villeneuve: Senna S, Pont de la Concorde, Hairpin, Casino Straight -> Wall of Champions
    return [
        (0, 0), (0, 125), (-22, 165), (25, 205), (75, 235), (68, 295),
        (105, 345), (92, 415), (132, 460), (138, 525), (92, 575),
        (40, 545), (30, 465), (10, 375), (-12, 285), (-35, 195),
        (-58, 105), (-65, 20), (-30, -52), (18, -45), (0, -12),
    ]


def monaco_ctrl() -> List[Tuple[float, float]]:
    # Circuit de Monaco: Ste Devote -> Beau Rivage -> Casino -> Mirabeau -> Hairpin -> Portier -> Tunnel -> Chicane -> Tabac -> Piscine -> Rascasse -> Anthony Noghes
    return [
        (0, 0), (0, 95), (20, 145), (55, 195), (95, 230), (130, 215),
        (150, 175), (195, 170), (225, 145), (185, 120), (200, 85),
        (245, 80), (255, 35), (210, -5), (150, -35), (90, -55),
        (45, -50), (35, -80), (-15, -95), (-40, -125), (-70, -105),
        (-65, -60), (-30, -40), (-15, -15),
    ]


def barcelona_ctrl() -> List[Tuple[float, float]]:
    # Barcelona-Catalunya: Long straight -> Elf T1-T2 -> Renault T3 -> Repsol -> Seat -> Wurth -> Campsa -> La Caixa -> Final sweeping curves
    return [
        (0, 0), (0, 145), (0, 285), (35, 325), (70, 300), (125, 305),
        (195, 285), (235, 240), (215, 185), (165, 165), (165, 115),
        (215, 95), (255, 125), (300, 105), (315, 45), (290, -20),
        (235, -65), (170, -85), (135, -125), (95, -135), (55, -105),
        (20, -125), (-20, -105), (-10, -45),
    ]


def red_bull_ring_ctrl() -> List[Tuple[float, float]]:
    # Red Bull Ring (Spielberg): Compact high-speed triangle-like hills
    return [
        (0, 0), (0, 140), (0, 270), (50, 310), (110, 275), (175, 250),
        (250, 240), (295, 200), (265, 145), (210, 125), (165, 95),
        (195, 45), (245, 5), (225, -55), (160, -80), (95, -75),
        (35, -85), (-10, -60), (0, -25),
    ]


def spa_ctrl() -> List[Tuple[float, float]]:
    # Spa-Francorchamps (7.004 km): La Source -> Eau Rouge/Raidillon -> Kemmel -> Les Combes -> Bruxelles -> Pouhon -> Stavelot -> Blanchimont -> Bus Stop
    return [
        (0, -60), (0, 85), (32, 135), (82, 105), (125, 55),
        (195, 80), (285, 115), (375, 145), (445, 125), (465, 60),
        (420, 15), (455, -35), (525, -15), (575, 45), (625, 15),
        (640, -65), (595, -135), (535, -175), (555, -245), (510, -305),
        (425, -315), (345, -280), (265, -230), (185, -185), (105, -150),
        (35, -135), (-25, -110),
    ]


def hungaroring_ctrl() -> List[Tuple[float, float]]:
    # Hungaroring: Twisty technical bowl
    return [
        (0, 0), (0, 130), (0, 250), (45, 285), (90, 250), (115, 195),
        (165, 185), (210, 215), (245, 180), (220, 130), (185, 115),
        (210, 75), (255, 65), (265, 15), (225, -25), (175, -15),
        (145, -55), (105, -90), (50, -90), (15, -120), (-25, -100),
        (-15, -45),
    ]


def zandvoort_ctrl() -> List[Tuple[float, float]]:
    # Zandvoort: Tarzan -> Gerlach -> Hugenholtz -> Hunserug -> Scheivlak -> Mastersbocht -> Hans Ernst -> Kumho -> banked Arie Luyendykbocht
    return [
        (0, 0), (0, 135), (0, 255), (40, 285), (75, 245), (60, 195),
        (95, 165), (135, 185), (175, 225), (220, 220), (240, 175),
        (205, 135), (195, 85), (240, 50), (245, -5), (195, -35),
        (155, -65), (115, -95), (65, -110), (25, -95), (-10, -55),
    ]


def monza_ctrl() -> List[Tuple[float, float]]:
    # Monza: Temple of Speed (long main straight -> Rettifilo -> Curva Grande -> Roggia -> Lesmo 1 & 2 -> Serraglio -> Ascari -> Parabolica)
    return [
        (0, 0), (0, 175), (0, 340), (30, 370), (50, 395), (95, 455),
        (155, 485), (215, 470), (245, 435), (285, 420), (330, 385),
        (345, 325), (320, 265), (295, 200), (280, 125), (250, 60),
        (210, 15), (195, -45), (150, -95), (85, -120), (25, -105),
        (-10, -55),
    ]


def madring_ctrl() -> List[Tuple[float, float]]:
    # Madring (Circuito IFEMA Madrid, 5.416 km semi-urban): fast straights, banked Monumental curve, technical IFEMA pavilions
    return [
        (0, 0), (0, 145), (0, 280), (40, 325), (95, 315), (135, 275),
        (185, 270), (245, 295), (305, 265), (325, 205), (295, 145),
        (240, 115), (230, 60), (275, 15), (290, -50), (245, -95),
        (180, -85), (135, -125), (75, -140), (20, -120), (-15, -75),
        (0, -30),
    ]


def baku_ctrl() -> List[Tuple[float, float]]:
    # Baku City Circuit (6.003 km): 2.2km Waterfront Straight + 90-degree blocks + narrow Castle uphill section
    return [
        (0, 0), (0, 180), (0, 360), (-85, 360), (-85, 260), (-170, 260),
        (-170, 355), (-260, 355), (-260, 280), (-295, 235), (-325, 175),
        (-305, 115), (-255, 80), (-210, 35), (-225, -35), (-185, -95),
        (-115, -110), (-45, -105), (0, -75),
    ]


def singapore_ctrl() -> List[Tuple[float, float]]:
    # Marina Bay Street Circuit: 90-deg city corners + Anderson Bridge + Marina waterfront Esplanade
    return [
        (0, 0), (0, 130), (-30, 170), (-85, 175), (-135, 145), (-195, 145),
        (-240, 195), (-240, 260), (-180, 290), (-115, 285), (-65, 240),
        (-15, 245), (30, 285), (95, 280), (135, 225), (125, 155),
        (165, 105), (175, 40), (130, -15), (80, -45), (35, -80),
        (-10, -70),
    ]


def cota_ctrl() -> List[Tuple[float, float]]:
    # Circuit of the Americas (Austin): Steep Turn 1 hairpin -> Maggotts-like S-curves -> hairpin -> long back straight -> Stadium complex
    return [
        (0, 0), (0, 145), (0, 280), (-45, 315), (-70, 270), (-40, 225),
        (-75, 180), (-45, 135), (-85, 95), (-135, 65), (-190, 45),
        (-225, 5), (-185, -35), (-95, -70), (5, -110), (115, -145),
        (205, -165), (245, -130), (205, -90), (145, -85), (125, -45),
        (160, -10), (125, 25), (65, 5), (25, -35), (0, -25),
    ]


def mexico_city_ctrl() -> List[Tuple[float, float]]:
    # Autodromo Hermanos Rodriguez: Long straight -> Moises Solana -> Esses -> Foro Sol baseball stadium -> Peraltada
    return [
        (0, 0), (0, 155), (0, 305), (35, 335), (75, 310), (135, 315),
        (195, 290), (225, 235), (200, 180), (235, 130), (275, 95),
        (295, 40), (265, -15), (210, -40), (155, -45), (115, -80),
        (65, -95), (20, -85), (-15, -45),
    ]


def interlagos_ctrl() -> List[Tuple[float, float]]:
    # Interlagos (Sao Paulo): Reta dos Boxes -> Senna S -> Curva do Sol -> Reta Oposta -> Descida do Lago -> Ferradura -> Laranjinha -> Pinheirinho -> Bico de Pato -> Juncao -> Subida dos Boxes
    return [
        (0, 0), (0, 135), (-30, 180), (-75, 175), (-125, 210), (-170, 255),
        (-210, 225), (-220, 165), (-190, 115), (-145, 100), (-135, 60),
        (-175, 30), (-195, -20), (-155, -60), (-105, -50), (-85, -95),
        (-35, -110), (10, -80), (0, -35),
    ]


def las_vegas_ctrl() -> List[Tuple[float, float]]:
    # Las Vegas Strip Circuit (6.201 km): High-speed Las Vegas Blvd Strip, Sphere loop, long straights & chicanes
    return [
        (0, 0), (0, 140), (-55, 175), (-125, 165), (-150, 215), (-100, 260),
        (-55, 300), (-85, 355), (-175, 395), (-285, 435), (-395, 470),
        (-465, 440), (-445, 370), (-380, 325), (-310, 275), (-240, 215),
        (-165, 145), (-95, 75), (-35, 10), (0, -25),
    ]


def lusail_ctrl() -> List[Tuple[float, float]]:
    # Lusail International Circuit (Qatar): High-speed flowing corners + long main straight
    return [
        (0, 0), (0, 155), (0, 310), (45, 350), (105, 340), (140, 290),
        (120, 235), (165, 200), (230, 215), (275, 185), (270, 125),
        (220, 85), (245, 35), (285, -15), (265, -75), (200, -105),
        (125, -115), (50, -105), (-15, -65),
    ]


def yas_marina_ctrl() -> List[Tuple[float, float]]:
    # Yas Marina (Abu Dhabi): Main straight -> T1 -> T5 hairpin -> long 1.2km straight -> Marsa corner -> Yas Hotel loop -> pit straight
    return [
        (0, 0), (0, 130), (40, 170), (105, 180), (145, 225), (125, 280),
        (155, 330), (240, 360), (340, 375), (415, 345), (395, 285),
        (335, 245), (315, 185), (275, 120), (220, 65), (165, 25),
        (110, -25), (55, -65), (10, -50),
    ]


def sepang_ctrl() -> List[Tuple[float, float]]:
    # Sepang International Circuit (Bonus #25, Malaysia): Dual massive parallel straights joined by twin hairpins + flowing loops
    return [
        (0, 0), (0, 155), (0, 305), (45, 340), (85, 300), (135, 305),
        (195, 280), (225, 225), (195, 165), (140, 145), (125, 95),
        (170, 60), (215, 10), (190, -55), (125, -75), (80, -35),
        (70, -90), (45, -135), (-10, -115), (-5, -55),
    ]


TRACK_SPECS: List[Dict] = [
    {
        "round": 1, "slug": "melbourne", "grandPrix": "Australian GP",
        "circuitName": "Albert Park Circuit", "city": "Melbourne", "country": "Australia",
        "lengthKm": 5.278, "laps": 58, "ctrl": melbourne_ctrl(),
        "corners": [
            (0.00, "PIT STRAIGHT"), (0.11, "JONES"), (0.17, "BRABHAM"),
            (0.27, "TURN 3"), (0.41, "WHITEFORD"), (0.55, "LAKESIDE"),
            (0.68, "CLARK"), (0.79, "WAITE"), (0.91, "PROST"),
        ],
        "drs": [(0.01, 0.09), (0.31, 0.45), (0.56, 0.67), (0.92, 0.99)],
        "elev": "gentle",
    },
    {
        "round": 2, "slug": "shanghai", "grandPrix": "Chinese GP",
        "circuitName": "Shanghai International Circuit", "city": "Shanghai", "country": "China",
        "lengthKm": 5.451, "laps": 56, "ctrl": shanghai_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.12, "TURN 1"), (0.18, "TURN 3"),
            (0.27, "TURN 6 HAIRPIN"), (0.42, "TURN 9"), (0.56, "TURN 12"),
            (0.71, "BACK STRAIGHT"), (0.85, "TURN 14 HAIRPIN"), (0.94, "TURN 16"),
        ],
        "drs": [(0.01, 0.10), (0.64, 0.83)],
        "elev": "gentle",
    },
    {
        "round": 3, "slug": "suzuka", "grandPrix": "Japanese GP",
        "circuitName": "Suzuka International Racing Course", "city": "Suzuka", "country": "Japan",
        "lengthKm": 5.807, "laps": 53, "ctrl": suzuka_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.10, "FIRST CURVE"), (0.20, "S CURVES"),
            (0.28, "DUNLOP"), (0.37, "DEGNER 1"), (0.49, "HAIRPIN"),
            (0.66, "SPOON CURVE"), (0.81, "130R"), (0.90, "CASIO TRIANGLE"),
        ],
        "drs": [(0.01, 0.09)],
        "elev": "suzuka_bridge",
    },
    {
        "round": 4, "slug": "bahrain", "grandPrix": "Bahrain GP",
        "circuitName": "Bahrain International Circuit", "city": "Sakhir", "country": "Bahrain",
        "lengthKm": 5.412, "laps": 57, "ctrl": bahrain_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.14, "TURN 1"), (0.27, "TURN 4"),
            (0.42, "TURN 6"), (0.55, "TURN 8 HAIRPIN"), (0.66, "TURN 10"),
            (0.79, "TURN 11"), (0.88, "TURN 13"), (0.95, "TURN 14"),
        ],
        "drs": [(0.01, 0.12), (0.18, 0.25), (0.68, 0.77)],
        "elev": "desert_dunes",
    },
    {
        "round": 5, "slug": "jeddah", "grandPrix": "Saudi Arabian GP",
        "circuitName": "Jeddah Corniche Circuit", "city": "Jeddah", "country": "Saudi Arabia",
        "lengthKm": 6.174, "laps": 50, "ctrl": jeddah_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.11, "TURN 1"), (0.22, "TURN 4"),
            (0.36, "TURN 8"), (0.48, "TURN 13 HAIRPIN"), (0.63, "TURN 16"),
            (0.77, "TURN 22"), (0.91, "TURN 27 HAIRPIN"),
        ],
        "drs": [(0.01, 0.09), (0.65, 0.75), (0.93, 0.99)],
        "elev": "flat",
    },
    {
        "round": 6, "slug": "miami", "grandPrix": "Miami GP",
        "circuitName": "Miami International Autodrome", "city": "Miami", "country": "USA",
        "lengthKm": 5.412, "laps": 57, "ctrl": miami_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.12, "TURN 1"), (0.25, "TURN 4"),
            (0.39, "TURN 7"), (0.51, "STADIUM ESSES"), (0.63, "TURN 11"),
            (0.75, "TURN 16"), (0.86, "TURN 17 HAIRPIN"), (0.95, "TURN 19"),
        ],
        "drs": [(0.01, 0.10), (0.58, 0.69), (0.74, 0.84)],
        "elev": "flat",
    },
    {
        "round": 7, "slug": "montreal", "grandPrix": "Canadian GP",
        "circuitName": "Circuit Gilles Villeneuve", "city": "Montreal", "country": "Canada",
        "lengthKm": 4.361, "laps": 70, "ctrl": montreal_ctrl(),
        "corners": [
            (0.00, "PIT STRAIGHT"), (0.09, "SENNA S"), (0.24, "TURN 3"),
            (0.41, "TURN 6"), (0.56, "L'EPINGLE HAIRPIN"), (0.76, "CASINO STRAIGHT"),
            (0.92, "WALL OF CHAMPIONS"),
        ],
        "drs": [(0.01, 0.07), (0.47, 0.54), (0.70, 0.89)],
        "elev": "flat",
    },
    {
        "round": 8, "slug": "monaco", "grandPrix": "Monaco GP",
        "circuitName": "Circuit de Monaco", "city": "Monte Carlo", "country": "Monaco",
        "lengthKm": 3.337, "laps": 78, "ctrl": monaco_ctrl(),
        "corners": [
            (0.00, "BOULEVARD ALBERT 1ER"), (0.10, "SAINTE DEVOTE"), (0.24, "CASINO SQUARE"),
            (0.37, "MIRABEAU"), (0.45, "FAIRMONT HAIRPIN"), (0.54, "PORTIER"),
            (0.62, "TUNNEL"), (0.72, "NOUVELLE CHICANE"), (0.80, "TABAC"),
            (0.87, "PISCINE"), (0.94, "LA RASCASSE"),
        ],
        "drs": [(0.01, 0.08)],
        "elev": "monaco_hill",
    },
    {
        "round": 9, "slug": "barcelona", "grandPrix": "Spanish GP",
        "circuitName": "Circuit de Barcelona-Catalunya", "city": "Barcelona", "country": "Spain",
        "lengthKm": 4.657, "laps": 66, "ctrl": barcelona_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.14, "ELF"), (0.25, "RENAULT"),
            (0.38, "REPSOL"), (0.51, "WURTH"), (0.64, "CAMPSA"),
            (0.77, "LA CAIXA"), (0.91, "NEW HOLLAND"),
        ],
        "drs": [(0.01, 0.12), (0.66, 0.75)],
        "elev": "hills",
    },
    {
        "round": 10, "slug": "red-bull-ring", "grandPrix": "Austrian GP",
        "circuitName": "Red Bull Ring", "city": "Spielberg", "country": "Austria",
        "lengthKm": 4.318, "laps": 71, "ctrl": red_bull_ring_ctrl(),
        "corners": [
            (0.00, "START STRAIGHT"), (0.14, "NIKI LAUDA KURVE"), (0.31, "REMUS"),
            (0.49, "SCHLOSSGOLD"), (0.64, "RAUCH"), (0.79, "WURTH"),
            (0.91, "RINDT"),
        ],
        "drs": [(0.01, 0.12), (0.16, 0.29), (0.33, 0.47)],
        "elev": "austria_hills",
    },
    {
        "round": 11, "slug": "silverstone", "grandPrix": "British GP",
        "circuitName": "Silverstone Circuit", "city": "Silverstone", "country": "UK",
        "lengthKm": 5.891, "laps": 52, "ctrl": silverstone_ctrl(),
        "corners": [
            (0.000, "HAMILTON STRAIGHT"), (0.051, "ABBEY"), (0.085, "FARM CURVE"),
            (0.130, "VILLAGE"), (0.157, "THE LOOP"), (0.191, "AINTREE"),
            (0.240, "WELLINGTON STRAIGHT"), (0.317, "BROOKLANDS"), (0.355, "LUFFIELD"),
            (0.410, "WOODCOTE"), (0.455, "NATIONAL PIT STRAIGHT"), (0.505, "COPSE"),
            (0.608, "MAGGOTTS"), (0.638, "BECKETTS"), (0.672, "CHAPEL CURVE"),
            (0.750, "HANGAR STRAIGHT"), (0.840, "STOWE"), (0.863, "VALE"),
            (0.945, "CLUB"), (0.972, "HAMILTON STRAIGHT"),
        ],
        "drs": [(0.21, 0.30), (0.71, 0.82)],
        "elev": "gentle",
    },
    {
        "round": 12, "slug": "spa", "grandPrix": "Belgian GP",
        "circuitName": "Circuit de Spa-Francorchamps", "city": "Spa", "country": "Belgium",
        "lengthKm": 7.004, "laps": 44, "ctrl": spa_ctrl(),
        "corners": [
            (0.00, "START STRAIGHT"), (0.05, "LA SOURCE"), (0.14, "EAU ROUGE"),
            (0.24, "KEMMEL STRAIGHT"), (0.33, "LES COMBES"), (0.44, "BRUXELLES"),
            (0.55, "POUHON"), (0.67, "FAGNES"), (0.76, "STAVELOT"),
            (0.86, "BLANCHIMONT"), (0.94, "BUS STOP CHICANE"),
        ],
        "drs": [(0.01, 0.04), (0.17, 0.31)],
        "elev": "spa_ardennes",
    },
    {
        "round": 13, "slug": "hungaroring", "grandPrix": "Hungarian GP",
        "circuitName": "Hungaroring", "city": "Budapest", "country": "Hungary",
        "lengthKm": 4.381, "laps": 70, "ctrl": hungaroring_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.14, "TURN 1"), (0.27, "TURN 4"),
            (0.43, "CHICANE"), (0.58, "TURN 8"), (0.74, "TURN 11"),
            (0.87, "TURN 13"), (0.94, "TURN 14"),
        ],
        "drs": [(0.01, 0.12), (0.16, 0.24)],
        "elev": "hills",
    },
    {
        "round": 14, "slug": "zandvoort", "grandPrix": "Dutch GP",
        "circuitName": "Circuit Zandvoort", "city": "Zandvoort", "country": "Netherlands",
        "lengthKm": 4.259, "laps": 72, "ctrl": zandvoort_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.14, "TARZANBOCHT"), (0.26, "HUGENHOLTZBOCHT"),
            (0.41, "HUNSERUG"), (0.54, "SCHEIVLAK"), (0.71, "MASTERSBOCHT"),
            (0.84, "KUMHOBOCHT"), (0.93, "ARIE LUYENDYKBOCHT"),
        ],
        "drs": [(0.01, 0.12), (0.74, 0.82)],
        "elev": "dunes",
    },
    {
        "round": 15, "slug": "monza", "grandPrix": "Italian GP",
        "circuitName": "Autodromo Nazionale Monza", "city": "Monza", "country": "Italy",
        "lengthKm": 5.793, "laps": 53, "ctrl": monza_ctrl(),
        "corners": [
            (0.00, "RETTIFILO TRIBUNE"), (0.16, "PRIMA VARIANTE"), (0.28, "CURVA GRANDE"),
            (0.40, "VARIANTE DELLA ROGGIA"), (0.52, "LESMO 1"), (0.60, "LESMO 2"),
            (0.76, "VARIANTE ASCARI"), (0.90, "CURVA ALBORETO"),
        ],
        "drs": [(0.01, 0.14), (0.64, 0.74)],
        "elev": "flat",
    },
    {
        "round": 16, "slug": "madring", "grandPrix": "Madrid GP",
        "circuitName": "Madring (Circuito IFEMA Madrid)", "city": "Madrid", "country": "Spain",
        "lengthKm": 5.416, "laps": 57, "ctrl": madring_ctrl(),
        "corners": [
            (0.00, "IFEMA MAIN STRAIGHT"), (0.13, "CURVA DE VALDEBEBAS"), (0.28, "LA MONUMENTAL"),
            (0.44, "PABELLON ESSES"), (0.59, "ENLACE NORTE"), (0.74, "CURVA HORTALEZA"),
            (0.89, "RECTA DE META"),
        ],
        "drs": [(0.01, 0.11), (0.62, 0.72), (0.91, 0.98)],
        "elev": "gentle",
    },
    {
        "round": 17, "slug": "baku", "grandPrix": "Azerbaijan GP",
        "circuitName": "Baku City Circuit", "city": "Baku", "country": "Azerbaijan",
        "lengthKm": 6.003, "laps": 51, "ctrl": baku_ctrl(),
        "corners": [
            (0.00, "WATERFRONT STRAIGHT"), (0.16, "TURN 1"), (0.28, "TURN 3"),
            (0.43, "TURN 7"), (0.58, "CASTLE SECTION"), (0.71, "TURN 15"),
            (0.84, "TURN 16"), (0.92, "FAST KINK"),
        ],
        "drs": [(0.01, 0.14), (0.20, 0.26)],
        "elev": "baku_castle",
    },
    {
        "round": 18, "slug": "singapore", "grandPrix": "Singapore GP",
        "circuitName": "Marina Bay Street Circuit", "city": "Singapore", "country": "Singapore",
        "lengthKm": 4.927, "laps": 62, "ctrl": singapore_ctrl(),
        "corners": [
            (0.00, "PIT STRAIGHT"), (0.11, "SHEARES"), (0.25, "MEMORIAL"),
            (0.39, "RAFFLES BOULEVARD"), (0.55, "REPUBLIC BOULEVARD"), (0.70, "ANDERSON BRIDGE"),
            (0.83, "ESPLANADE"), (0.93, "FINAL CORNER"),
        ],
        "drs": [(0.01, 0.09), (0.31, 0.37), (0.59, 0.68)],
        "elev": "flat",
    },
    {
        "round": 19, "slug": "cota", "grandPrix": "United States GP",
        "circuitName": "Circuit of the Americas", "city": "Austin", "country": "USA",
        "lengthKm": 5.513, "laps": 56, "ctrl": cota_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.13, "TURN 1 BIG RED"), (0.26, "ESSES"),
            (0.44, "TURN 11 HAIRPIN"), (0.61, "BACK STRAIGHT"), (0.71, "TURN 12"),
            (0.83, "TURN 16 CAROUSEL"), (0.94, "TURN 20"),
        ],
        "drs": [(0.01, 0.11), (0.48, 0.68)],
        "elev": "cota_hill",
    },
    {
        "round": 20, "slug": "mexico-city", "grandPrix": "Mexico City GP",
        "circuitName": "Autodromo Hermanos Rodriguez", "city": "Mexico City", "country": "Mexico",
        "lengthKm": 4.304, "laps": 71, "ctrl": mexico_city_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.18, "MOISES SOLANA"), (0.32, "TURN 4"),
            (0.49, "ESSES"), (0.66, "TURN 12"), (0.79, "FORO SOL STADIUM"),
            (0.91, "MANSO / PERALTADA"),
        ],
        "drs": [(0.01, 0.16), (0.21, 0.30)],
        "elev": "flat",
    },
    {
        "round": 21, "slug": "interlagos", "grandPrix": "Sao Paulo GP",
        "circuitName": "Autodromo Jose Carlos Pace (Interlagos)", "city": "Sao Paulo", "country": "Brazil",
        "lengthKm": 4.309, "laps": 71, "ctrl": interlagos_ctrl(),
        "corners": [
            (0.00, "RETA DOS BOXES"), (0.13, "SENNA S"), (0.24, "CURVA DO SOL"),
            (0.36, "DESCIDA DO LAGO"), (0.53, "FERRADURA"), (0.67, "PINHEIRINHO"),
            (0.80, "BICO DE PATO"), (0.90, "JUNCAO"),
        ],
        "drs": [(0.01, 0.11), (0.27, 0.34)],
        "elev": "hills",
    },
    {
        "round": 22, "slug": "las-vegas", "grandPrix": "Las Vegas GP",
        "circuitName": "Las Vegas Strip Circuit", "city": "Las Vegas", "country": "USA",
        "lengthKm": 6.201, "laps": 50, "ctrl": las_vegas_ctrl(),
        "corners": [
            (0.00, "HARMON STRAIGHT"), (0.13, "TURN 1"), (0.28, "SPHERE LOOP"),
            (0.43, "SANDS AVENUE"), (0.63, "THE STRIP STRAIGHT"), (0.81, "HARMON CHICANE"),
            (0.93, "FINAL TURN"),
        ],
        "drs": [(0.01, 0.11), (0.48, 0.78)],
        "elev": "flat",
    },
    {
        "round": 23, "slug": "lusail", "grandPrix": "Qatar GP",
        "circuitName": "Lusail International Circuit", "city": "Lusail", "country": "Qatar",
        "lengthKm": 5.419, "laps": 57, "ctrl": lusail_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.16, "TURN 1"), (0.31, "TURN 4"),
            (0.46, "TURN 6 HAIRPIN"), (0.62, "TURN 10"), (0.76, "TRIPLE RIGHT"),
            (0.90, "TURN 16"),
        ],
        "drs": [(0.01, 0.14)],
        "elev": "desert_dunes",
    },
    {
        "round": 24, "slug": "yas-marina", "grandPrix": "Abu Dhabi GP",
        "circuitName": "Yas Marina Circuit", "city": "Yas Marina", "country": "UAE",
        "lengthKm": 5.281, "laps": 58, "ctrl": yas_marina_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.11, "TURN 1"), (0.26, "TURN 5 HAIRPIN"),
            (0.46, "BACK STRAIGHT"), (0.58, "TURN 9"), (0.74, "MARSA CORNER"),
            (0.86, "HOTEL SECTION"), (0.94, "TURN 16"),
        ],
        "drs": [(0.01, 0.09), (0.33, 0.54), (0.59, 0.71)],
        "elev": "flat",
    },
    {
        "round": 25, "slug": "sepang", "grandPrix": "Malaysian GP (Bonus)",
        "circuitName": "Sepang International Circuit", "city": "Sepang", "country": "Malaysia",
        "lengthKm": 5.543, "laps": 56, "ctrl": sepang_ctrl(),
        "corners": [
            (0.00, "MAIN STRAIGHT"), (0.15, "PANGKOR LAUT"), (0.29, "TURN 4"),
            (0.45, "GENTING"), (0.61, "KLIA TURN 9"), (0.76, "BERJAYA HILLS"),
            (0.88, "PENANG STRAIGHT"), (0.94, "TURN 15 HAIRPIN"),
        ],
        "drs": [(0.01, 0.13), (0.81, 0.92)],
        "elev": "hills",
    },
]


# Circuit-specific authentic FIA widths (halfWidth, kerbOuter, barrierOffset),
# regional kerb color palettes, run-off style, and Sector 1 / Sector 2 splits.
CIRCUIT_METADATA: Dict[str, Dict] = {
    "melbourne": {
        "widths": (7.6, 9.1, 12.6),
        "kerbColors": ["#eab308", "#16a34a", "#f8fafc"],
        "runoffStyle": "fia_blue",
        "sectors": [0.31, 0.66],
    },
    "shanghai": {
        "widths": (8.5, 10.1, 14.6),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "fia_red",
        "sectors": [0.33, 0.65],
    },
    "suzuka": {
        "widths": (7.6, 9.2, 13.4),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "gravel",
        "sectors": [0.34, 0.68],
    },
    "bahrain": {
        "widths": (8.5, 10.1, 14.6),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "fia_red",
        "sectors": [0.31, 0.67],
    },
    "jeddah": {
        "widths": (7.3, 8.6, 10.8),
        "kerbColors": ["#15803d", "#f8fafc"],
        "runoffStyle": "street_concrete",
        "sectors": [0.34, 0.69],
    },
    "miami": {
        "widths": (7.6, 9.0, 11.8),
        "kerbColors": ["#06b6d4", "#ec4899", "#f8fafc"],
        "runoffStyle": "fia_teal",
        "sectors": [0.32, 0.66],
    },
    "montreal": {
        "widths": (7.4, 8.8, 11.4),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "street_concrete",
        "sectors": [0.30, 0.64],
    },
    "monaco": {
        "widths": (6.5, 7.5, 9.2),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "street_concrete",
        "sectors": [0.34, 0.69],
    },
    "barcelona": {
        "widths": (8.0, 9.6, 13.8),
        "kerbColors": ["#dc2626", "#facc15"],
        "runoffStyle": "gravel",
        "sectors": [0.31, 0.67],
    },
    "red-bull-ring": {
        "widths": (8.0, 9.6, 13.8),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "fia_red",
        "sectors": [0.31, 0.66],
    },
    "silverstone": {
        "widths": (8.0, 9.6, 13.6),
        "kerbColors": ["#111827", "#f8fafc"],
        "runoffStyle": "gravel",
        "sectors": [0.31, 0.68],
    },
    "spa": {
        "widths": (8.0, 9.6, 13.8),
        "kerbColors": ["#dc2626", "#facc15"],
        "runoffStyle": "gravel",
        "sectors": [0.32, 0.72],
    },
    "hungaroring": {
        "widths": (7.5, 9.0, 13.2),
        "kerbColors": ["#dc2626", "#f8fafc", "#16a34a"],
        "runoffStyle": "gravel",
        "sectors": [0.33, 0.68],
    },
    "zandvoort": {
        "widths": (7.3, 8.8, 12.8),
        "kerbColors": ["#f97316", "#f8fafc"],
        "runoffStyle": "gravel",
        "sectors": [0.34, 0.68],
    },
    "monza": {
        "widths": (7.9, 9.5, 13.8),
        "kerbColors": ["#16a34a", "#f8fafc", "#dc2626"],
        "runoffStyle": "gravel",
        "sectors": [0.33, 0.67],
    },
    "madring": {
        "widths": (8.0, 9.6, 13.8),
        "kerbColors": ["#dc2626", "#facc15"],
        "runoffStyle": "fia_blue",
        "sectors": [0.32, 0.66],
    },
    "baku": {
        "widths": (6.9, 8.0, 10.2),
        "kerbColors": ["#0ea5e9", "#f8fafc"],
        "runoffStyle": "street_concrete",
        "sectors": [0.34, 0.68],
    },
    "singapore": {
        "widths": (7.0, 8.2, 10.4),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "street_concrete",
        "sectors": [0.33, 0.67],
    },
    "cota": {
        "widths": (8.5, 10.1, 14.6),
        "kerbColors": ["#1d4ed8", "#f8fafc", "#dc2626"],
        "runoffStyle": "fia_blue",
        "sectors": [0.32, 0.68],
    },
    "mexico-city": {
        "widths": (8.0, 9.6, 13.8),
        "kerbColors": ["#16a34a", "#f8fafc", "#dc2626"],
        "runoffStyle": "fia_blue",
        "sectors": [0.33, 0.67],
    },
    "interlagos": {
        "widths": (7.6, 9.2, 13.4),
        "kerbColors": ["#16a34a", "#facc15", "#f8fafc"],
        "runoffStyle": "gravel",
        "sectors": [0.29, 0.72],
    },
    "las-vegas": {
        "widths": (7.5, 8.8, 11.2),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "street_concrete",
        "sectors": [0.33, 0.68],
    },
    "lusail": {
        "widths": (8.5, 10.1, 14.6),
        "kerbColors": ["#881337", "#f8fafc"],
        "runoffStyle": "fia_teal",
        "sectors": [0.34, 0.68],
    },
    "yas-marina": {
        "widths": (8.5, 10.1, 14.6),
        "kerbColors": ["#0284c7", "#f8fafc"],
        "runoffStyle": "fia_teal",
        "sectors": [0.31, 0.67],
    },
    "sepang": {
        "widths": (8.5, 10.1, 14.6),
        "kerbColors": ["#dc2626", "#f8fafc"],
        "runoffStyle": "gravel",
        "sectors": [0.33, 0.68],
    },
}


def centripetal_catmull_rom(
    p0: Tuple[float, float],
    p1: Tuple[float, float],
    p2: Tuple[float, float],
    p3: Tuple[float, float],
    u_local: float,
    alpha: float = 0.5,
) -> Tuple[float, float]:
    """Centripetal Catmull-Rom (alpha=0.5) guarantees C1 continuity with zero cusps or self-intersections."""
    def knot_delta(a: Tuple[float, float], b: Tuple[float, float]) -> float:
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        return max(1e-4, d) ** alpha

    t0 = 0.0
    t1 = t0 + knot_delta(p0, p1)
    t2 = t1 + knot_delta(p1, p2)
    t3 = t2 + knot_delta(p2, p3)
    t = t1 + u_local * (t2 - t1)

    def lerp2(a: Tuple[float, float], b: Tuple[float, float], ta: float, tb: float) -> Tuple[float, float]:
        denom = max(1e-7, tb - ta)
        w1 = (tb - t) / denom
        w2 = (t - ta) / denom
        return (a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2)

    a1 = lerp2(p0, p1, t0, t1)
    a2 = lerp2(p1, p2, t1, t2)
    a3 = lerp2(p2, p3, t2, t3)
    b1 = lerp2(a1, a2, t0, t2)
    b2 = lerp2(a2, a3, t1, t3)
    return lerp2(b1, b2, t1, t2)


def compute_elevation(u: float, mode: str, slug: str = "") -> float:
    if mode == "flat":
        return 0.0

    # Smooth window keeping u near 0 / 1 flat for start grid & pit building
    flat_blend = min(1.0, min(u, 1.0 - u) / 0.055)
    flat_blend = flat_blend * flat_blend * (3 - 2 * flat_blend)

    if mode == "suzuka_bridge":
        # Suzuka authentic figure-8 crossover: crisp underpass dip at u ~ 0.440, overpass bridge deck at u ~ 0.800
        under = -5.0 * math.exp(-((u - 0.440) / 0.048) ** 2)
        over = 6.6 * math.exp(-((u - 0.800) / 0.056) ** 2)
        esses = 3.2 * math.exp(-((u - 0.24) / 0.085) ** 2)
        gentle = 1.4 * math.sin(u * 2 * math.pi * 2.0 + 0.3)
        return ((gentle + esses) * flat_blend) + under + over

    if mode == "spa_ardennes":
        # Authentic Ardennes elevation: dip to Eau Rouge (0.10), steep Raidillon climb to Kemmel (0.24, +24m),
        # plunge down through Pouhon (0.56), steady climb back through Blanchimont
        eau_rouge_dip = -4.5 * math.exp(-((u - 0.095) / 0.032) ** 2)
        raidillon_plateau = 22.0 * math.exp(-((u - 0.26) / 0.14) ** 2)
        pouhon_valley = -7.5 * math.exp(-((u - 0.62) / 0.13) ** 2)
        base_wave = 5.0 * math.sin(u * 2 * math.pi - 0.55)
        return (eau_rouge_dip + raidillon_plateau + pouhon_valley + base_wave) * flat_blend

    if mode == "austria_hills":
        # Red Bull Ring Styrian Alps: steep T1->Remus T3 climb (+17m peak at u ~ 0.30), fast downhill Rauch/Wurth
        remus_peak = 16.5 * math.exp(-((u - 0.30) / 0.15) ** 2)
        undulation = 3.6 * math.sin(u * 2 * math.pi - 0.35) + 2.0 * math.cos(u * 2 * math.pi * 2.0)
        return (remus_peak + undulation) * flat_blend

    if mode == "cota_hill":
        # Iconic steep Turn 1 "Big Red" climb (+21m at u ~ 0.13), flowing descent through Esses
        t1_climb = 20.5 * math.exp(-((u - 0.13) / 0.072) ** 2)
        back_hill = 5.2 * math.exp(-((u - 0.72) / 0.11) ** 2)
        wave = 2.6 * math.sin(u * 2 * math.pi * 2.0)
        return (t1_climb + back_hill + wave) * flat_blend

    if mode == "monaco_hill":
        # Climb Beau Rivage up to Casino Square (+13.5m at u ~ 0.24), descend Mirabeau/Hairpin to flat sea-level Harbor Tunnel/Piscine
        climb = 13.5 * math.exp(-((u - 0.24) / 0.12) ** 2)
        return climb * flat_blend

    if mode == "baku_castle":
        # Medieval Icherisheher Castle hill climb (+9.2m at u ~ 0.58)
        climb = 9.2 * math.exp(-((u - 0.58) / 0.115) ** 2)
        return climb * flat_blend

    if slug == "interlagos":
        # Interlagos authentic bowl: downhill Senna S -> low lake valley at Ferradura -> steep Subida dos Boxes climb
        valley = -9.5 * math.exp(-((u - 0.48) / 0.24) ** 2)
        senna_drop = -3.8 * math.exp(-((u - 0.18) / 0.09) ** 2)
        return (valley + senna_drop) * flat_blend

    if mode == "hills":
        y = 5.2 * math.sin(u * 2 * math.pi * 2.0 + 0.4) + 2.4 * math.cos(u * 2 * math.pi * 3.0 - 0.7)
        return y * flat_blend

    if mode in ("dunes", "desert_dunes"):
        y = 3.2 * math.sin(u * 2 * math.pi * 2.0 + 0.6) + 1.5 * math.cos(u * 2 * math.pi * 4.0)
        return y * flat_blend

    # "gentle" (Silverstone, Melbourne, Madring)
    y = 1.45 * math.sin(u * 2 * math.pi * 2.0 + 0.4) + 0.85 * math.cos(u * 2 * math.pi * 3.0 - 0.8)
    return y * flat_blend


def compute_banking_rad(u: float, curv: float, slug: str) -> float:
    """
    Computes authentic lateral road banking / camber in radians.
    Sign convention matches physics.ts:
      bank > 0 => right edge (+rx) elevated -> assists LEFT turns (curv < 0)
      bank < 0 => left edge (-rx) elevated -> assists RIGHT turns (curv > 0)
    So positive-camber banking assisting the corner has sign(bank) = -sign(curv).
    """
    # Keep start/finish straight completely level (Zandvoort Luyendykbocht tapers cleanly before u=0.97)
    start_window = min(1.0, min(u, 1.0 - u) / 0.032)
    start_window = start_window * start_window * (3 - 2 * start_window)
    turn_sign = -1.0 if curv > 0 else (1.0 if curv < 0 else 0.0)

    # Base gentle positive camber on corners (~1.5 to 3.5 degrees)
    base_camber = turn_sign * min(0.055, abs(curv) * 4.2)

    extra = 0.0
    if slug == "zandvoort":
        # Iconic Zandvoort 16-deg Hugenholtzbocht (T3, u ~ 0.26) and 18-deg Arie Luyendykbocht (T14, u ~ 0.92)
        hugen = 0.25 * math.exp(-((u - 0.26) / 0.048) ** 2)
        luyendyk = 0.29 * math.exp(-((u - 0.925) / 0.042) ** 2)
        tarzan = 0.08 * math.exp(-((u - 0.14) / 0.04) ** 2)
        # Both Hugenholtz and Luyendyk are clockwise right-handers (left outer wall high => negative bank)
        extra = -(hugen + luyendyk + tarzan)
    elif slug == "madring":
        # La Monumental banked bowl curve (u ~ 0.28, ~14 degrees)
        monumental = 0.22 * math.exp(-((u - 0.28) / 0.058) ** 2)
        extra = (turn_sign if turn_sign != 0 else -1.0) * monumental
    elif slug == "spa":
        # Eau Rouge/Raidillon compression camber & Pouhon bowl camber
        extra = turn_sign * (
            0.065 * math.exp(-((u - 0.14) / 0.045) ** 2)
            + 0.055 * math.exp(-((u - 0.55) / 0.055) ** 2)
        )
    elif slug == "interlagos":
        # Natural bowl camber at Curva do Sol & Juncao
        extra = turn_sign * (
            0.05 * math.exp(-((u - 0.24) / 0.05) ** 2)
            + 0.06 * math.exp(-((u - 0.90) / 0.045) ** 2)
        )
    elif slug == "suzuka":
        # Spoon Curve & 130R subtle positive camber
        extra = turn_sign * (
            0.05 * math.exp(-((u - 0.66) / 0.055) ** 2)
            + 0.045 * math.exp(-((u - 0.81) / 0.04) ** 2)
        )

    bank = (base_camber + extra) * start_window
    return max(-0.33, min(0.33, bank))


def build_track_samples(
    ctrl: List[Tuple[float, float]],
    target_length_m: float,
    elev_mode: str,
    slug: str,
    n_samples: int = 440,
):
    n = len(ctrl)
    dense_steps = n * 28
    dense_pts: List[Tuple[float, float]] = []
    for i in range(dense_steps):
        f = (i / dense_steps) * n
        seg = int(math.floor(f)) % n
        t = f - math.floor(f)
        p0 = ctrl[(seg - 1) % n]
        p1 = ctrl[seg]
        p2 = ctrl[(seg + 1) % n]
        p3 = ctrl[(seg + 2) % n]
        dense_pts.append(centripetal_catmull_rom(p0, p1, p2, p3, t, alpha=0.5))

    # Measure raw closed loop length, then uniformly scale around centroid to exact target_length_m
    raw_len = 0.0
    cx = sum(p[0] for p in dense_pts) / len(dense_pts)
    cz = sum(p[1] for p in dense_pts) / len(dense_pts)
    for i in range(dense_steps):
        ax, az = dense_pts[i]
        bx, bz = dense_pts[(i + 1) % dense_steps]
        raw_len += math.hypot(bx - ax, bz - az)

    scale = target_length_m / max(1e-6, raw_len)
    scaled_pts = [((px - cx) * scale, (pz - cz) * scale) for (px, pz) in dense_pts]

    cum_len = [0.0]
    for i in range(1, dense_steps + 1):
        ax, az = scaled_pts[i - 1]
        bx, bz = scaled_pts[i % dense_steps]
        cum_len.append(cum_len[-1] + math.hypot(bx - ax, bz - az))

    total_len = cum_len[-1]
    samples_xz = []
    j = 0
    for k in range(n_samples):
        target = (k / n_samples) * total_len
        while j < dense_steps - 1 and cum_len[j + 1] < target:
            j += 1
        seg_len = max(1e-9, cum_len[j + 1] - cum_len[j])
        alpha_seg = (target - cum_len[j]) / seg_len
        ax, az = scaled_pts[j]
        bx, bz = scaled_pts[(j + 1) % dense_steps]
        x = ax + (bx - ax) * alpha_seg
        z = az + (bz - az) * alpha_seg
        samples_xz.append([round(x, 3), round(z, 3)])

    ds = total_len / n_samples
    enriched = []
    for i in range(n_samples):
        prev_p = samples_xz[(i - 2) % n_samples]
        curr_p = samples_xz[i]
        next_p = samples_xz[(i + 2) % n_samples]
        tx = next_p[0] - prev_p[0]
        tz = next_p[1] - prev_p[1]
        tlen = max(1e-9, math.hypot(tx, tz))
        tx /= tlen
        tz /= tlen
        rx = -tz
        rz = tx

        p_a = samples_xz[(i - 4) % n_samples]
        p_b = samples_xz[(i + 4) % n_samples]
        v1x, v1z = curr_p[0] - p_a[0], curr_p[1] - p_a[1]
        v2x, v2z = p_b[0] - curr_p[0], p_b[1] - curr_p[1]
        cross = v1x * v2z - v1z * v2x
        dot = v1x * v2x + v1z * v2z
        ang = math.atan2(cross, dot)
        curv = ang / (8 * ds)

        u = i / n_samples
        y = compute_elevation(u, elev_mode, slug)
        bank = compute_banking_rad(u, curv, slug)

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
            "bank": round(bank, 4),
        })

    # Smooth banking slightly so roll transitions feel fluid at 330 km/h
    raw_banks = [s["bank"] for s in enriched]
    for _ in range(3):
        sm_banks = []
        for i in range(n_samples):
            acc = 0.0
            for k in range(-2, 3):
                acc += raw_banks[(i + k) % n_samples]
            sm_banks.append(acc / 5.0)
        raw_banks = sm_banks
    for i in range(n_samples):
        enriched[i]["bank"] = round(raw_banks[i], 4)

    # Smooth racing line target lateral offset + authentic apex/exit kerb masks (0=none, 1=flat, 2=sawtooth, 3=sausage)
    raw_rl = []
    for i in range(n_samples):
        c_sum = 0.0
        for w in range(-5, 9):
            c_sum += enriched[(i + w) % n_samples]["curv"]
        c_avg = c_sum / 14.0
        rl = max(-4.8, min(4.8, c_avg * 260.0))
        raw_rl.append(rl)

    for _ in range(4):
        smoothed = []
        for i in range(n_samples):
            acc = 0.0
            for k in range(-3, 4):
                acc += raw_rl[(i + k) % n_samples]
            smoothed.append(acc / 7.0)
        raw_rl = smoothed

    for i in range(n_samples):
        enriched[i]["racingOffset"] = round(raw_rl[i], 3)
        c_now = enriched[i]["curv"]
        c_prev = enriched[(i - 5) % n_samples]["curv"]
        abs_c = abs(c_now)
        # Right turn (curv > 0): right kerb is inside apex, left kerb is corner exit!
        kerb_l = 0
        kerb_r = 0
        if abs_c > 0.0088:
            if c_now > 0:
                kerb_r = 3  # Inside apex sausage kerb
                kerb_l = 2  # Outside entry/exit sawtooth kerb
            else:
                kerb_l = 3
                kerb_r = 2
        elif abs_c > 0.0034:
            if c_now > 0:
                kerb_r = 2
                kerb_l = 1
            else:
                kerb_l = 2
                kerb_r = 1
        elif abs_c > 0.0018:
            if c_now > 0:
                kerb_r = 1
            else:
                kerb_l = 1
        elif abs(c_prev) > 0.0036:
            # Corner exit run-out kerb on the outside edge
            if c_prev > 0:
                kerb_l = 2
            else:
                kerb_r = 2
        enriched[i]["kerbL"] = kerb_l
        enriched[i]["kerbR"] = kerb_r

    return total_len, enriched


def build_pit_lane(
    samples,
    pit_entry_u: float = 0.945,
    pit_exit_u: float = 0.055,
    barrier_offset: float = 13.6,
):
    """Build pit lane parallel to main straight on the right/inside (+rx, +rz)."""
    n = len(samples)
    pit_pts = []
    span = (1.0 - pit_entry_u) + pit_exit_u
    steps = 44
    pit_lat = barrier_offset + 4.9
    for i in range(steps + 1):
        t = i / steps
        u = (pit_entry_u + t * span) % 1.0
        idx = int(u * n) % n
        s = samples[idx]
        if t < 0.2:
            blend = t / 0.2
            lat = pit_lat * (blend * blend * (3 - 2 * blend))
        elif t > 0.8:
            blend = (1.0 - t) / 0.2
            lat = pit_lat * (blend * blend * (3 - 2 * blend))
        else:
            lat = pit_lat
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


def check_min_clearance(samples, allow_bridge: bool = False) -> float:
    """Verify non-adjacent track samples do not self-intersect in 3D."""
    n = len(samples)
    min_d = 1e9
    for i in range(n):
        si = samples[i]
        for j in range(i + 20, n - 20):
            sj = samples[j]
            dx = si["x"] - sj["x"]
            dz = si["z"] - sj["z"]
            dy = si["y"] - sj["y"]
            d3d = math.hypot(dx, dy * 4.0, dz)
            if allow_bridge and abs(dy) > 4.5:
                continue
            if d3d < min_d:
                min_d = d3d
    return min_d


def main():
    tracks_dir = os.path.join("public", "assets", "tracks")
    os.makedirs(tracks_dir, exist_ok=True)

    for spec in TRACK_SPECS:
        slug = spec["slug"]
        meta = CIRCUIT_METADATA[slug]
        half_w, kerb_outer, barrier_off = meta["widths"]

        target_m = round(spec["lengthKm"] * 1000.0, 1)
        total_len, samples = build_track_samples(
            spec["ctrl"],
            target_length_m=target_m,
            elev_mode=spec["elev"],
            slug=slug,
            n_samples=440,
        )
        min_clear = check_min_clearance(samples, allow_bridge=(slug == "suzuka"))
        pit_entry_u = 0.945
        pit_exit_u = 0.055
        pit_lane = build_pit_lane(samples, pit_entry_u, pit_exit_u, barrier_off)

        # Authentic metric braking boards (150m / 100m / 50m) placed on the outside of every major braking zone
        braking_zones = []
        corner_list = spec["corners"]
        n_samp = len(samples)
        last_board_u = -1.0
        for cu, cname in corner_list:
            # Skip straight labels
            if "straight" in cname.lower():
                continue
            # Inspect peak curvature near corner to filter out flat-out kinks & determine turn direction
            c_idx = int(cu * n_samp) % n_samp
            peak_curv = 0.0
            signed_curv = 0.0
            for off in range(-6, 10):
                cv = samples[(c_idx + off) % n_samp]["curv"]
                if abs(cv) > abs(peak_curv):
                    peak_curv = cv
                signed_curv += cv
            if abs(peak_curv) < 0.0085:
                continue
            # Avoid overlapping board sets when two corners are < 220m apart
            if last_board_u >= 0:
                gap_m = ((cu - last_board_u) % 1.0) * total_len
                if gap_m < 220.0:
                    continue
            last_board_u = cu
            # Place on the outside of the corner (-1 left for right-hander, +1 right for left-hander),
            # keeping clear of pit lane on the right side near start/finish
            out_side = -1.0 if signed_curv >= 0.0 else 1.0
            for dist_m, label in [(150.0, "150"), (100.0, "100"), (50.0, "50")]:
                bu = (cu - (dist_m / max(1000.0, total_len))) % 1.0
                side = out_side
                if side > 0 and (bu >= pit_entry_u - 0.01 or bu <= pit_exit_u + 0.01):
                    side = -1.0
                braking_zones.append({"u": round(bu, 5), "side": side, "label": label})

        drs_zones = [
            {
                "name": f"DRS Zone {idx + 1}",
                "detectionU": round((d_start - 0.02) % 1.0, 4),
                "startU": d_start,
                "endU": d_end,
            }
            for idx, (d_start, d_end) in enumerate(spec["drs"])
        ]

        out = {
            "slug": slug,
            "round": spec["round"],
            "grandPrix": spec["grandPrix"],
            "circuitName": spec["circuitName"],
            "city": spec["city"],
            "country": spec["country"],
            "lengthKm": spec["lengthKm"],
            "laps": spec["laps"],
            "trackLength": round(total_len, 1),
            "halfWidth": half_w,
            "kerbOuter": kerb_outer,
            "barrierOffset": barrier_off,
            "kerbColors": meta["kerbColors"],
            "runoffStyle": meta["runoffStyle"],
            "sectors": meta["sectors"],
            "sampleCount": len(samples),
            "startLineU": 0.0,
            "pitEntryU": pit_entry_u,
            "pitExitU": pit_exit_u,
            "isPlaceholder": True,
            "corners": [{"u": u, "name": name} for u, name in spec["corners"]],
            "drsZones": drs_zones,
            "brakingBoards": braking_zones,
            "pitLane": pit_lane,
            "samples": samples,
        }

        out_path = os.path.join(tracks_dir, f"{slug}.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(out, f, separators=(",", ":"))

        if slug == "silverstone":
            default_path = os.path.join("src", "game", "trackData.generated.json")
            with open(default_path, "w", encoding="utf-8") as f:
                json.dump(out, f, separators=(",", ":"))

        max_bank_deg = max(abs(s["bank"]) for s in samples) * 180.0 / math.pi
        elev_span = max(s["y"] for s in samples) - min(s["y"] for s in samples)
        print(
            f"[{spec['round']:2d}] {slug:15s} | len={total_len:7.1f}m | w={half_w*2:4.1f}m | "
            f"elev={elev_span:4.1f}m | maxBank={max_bank_deg:4.1f}deg | minClear={min_clear:5.1f}m"
        )


if __name__ == "__main__":
    main()

