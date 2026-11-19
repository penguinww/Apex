export interface CarLivery {
  id: string;
  teamName: string;
  label: string;
  swatchHex: string;
  bodyColor: number;
  secondaryColor: number;
  accentColor: number;
}

/** All 11 real 2026 Formula 1 team liveries (§3). */
export const SHOWCASE_LIVERIES: CarLivery[] = [
  {
    id: 'mclaren',
    teamName: 'McLaren',
    label: 'McLaren Papaya',
    swatchHex: '#ff8000',
    bodyColor: 0xff8000,
    secondaryColor: 0x15171c,
    accentColor: 0x29b6f6,
  },
  {
    id: 'mercedes',
    teamName: 'Mercedes',
    label: 'Mercedes Silver',
    swatchHex: '#aeb8c4',
    bodyColor: 0xaeb8c4,
    secondaryColor: 0x10151b,
    accentColor: 0x00d2be,
  },
  {
    id: 'red-bull',
    teamName: 'Red Bull Racing',
    label: 'Red Bull Navy',
    swatchHex: '#1d3273',
    bodyColor: 0x16224e,
    secondaryColor: 0x0d1328,
    accentColor: 0xffd000,
  },
  {
    id: 'ferrari',
    teamName: 'Ferrari',
    label: 'Ferrari Rosso',
    swatchHex: '#dc0700',
    bodyColor: 0xdc0700,
    secondaryColor: 0x16191f,
    accentColor: 0xffdf00,
  },
  {
    id: 'williams',
    teamName: 'Williams',
    label: 'Williams Blue',
    swatchHex: '#005aff',
    bodyColor: 0x005aff,
    secondaryColor: 0x0a1c4d,
    accentColor: 0x38bdf8,
  },
  {
    id: 'racing-bulls',
    teamName: 'Racing Bulls',
    label: 'Racing Bulls White',
    swatchHex: '#edf1f7',
    bodyColor: 0xedf1f7,
    secondaryColor: 0x12306b,
    accentColor: 0xe11d48,
  },
  {
    id: 'aston-martin',
    teamName: 'Aston Martin',
    label: 'Aston Martin Green',
    swatchHex: '#00594f',
    bodyColor: 0x00594f,
    secondaryColor: 0x0b221e,
    accentColor: 0xc4ea18,
  },
  {
    id: 'haas',
    teamName: 'Haas',
    label: 'Haas White/Red',
    swatchHex: '#d5dbe3',
    bodyColor: 0xe6eaef,
    secondaryColor: 0x171a20,
    accentColor: 0xe10600,
  },
  {
    id: 'audi',
    teamName: 'Audi',
    label: 'Audi Titanium/Red',
    swatchHex: '#949ca6',
    bodyColor: 0xb4bcc4,
    secondaryColor: 0x1b1e24,
    accentColor: 0xf01e14,
  },
  {
    id: 'alpine',
    teamName: 'Alpine',
    label: 'Alpine Blue/Pink',
    swatchHex: '#0072ce',
    bodyColor: 0x0072ce,
    secondaryColor: 0x141b29,
    accentColor: 0xf465b6,
  },
  {
    id: 'cadillac',
    teamName: 'Cadillac',
    label: 'Cadillac Black/White',
    swatchHex: '#20242c',
    bodyColor: 0x15181e,
    secondaryColor: 0xf0f3f7,
    accentColor: 0xd4af37,
  },
];

export const DEFAULT_LIVERY = SHOWCASE_LIVERIES[3]; // Ferrari Rosso
