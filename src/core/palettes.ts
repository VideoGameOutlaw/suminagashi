export interface Pigment {
  readonly name: string;
  readonly color: string;
}

export interface Palette {
  readonly name: string;
  readonly pigments: readonly Pigment[];
}

const set = (name: string, entries: readonly (readonly [string, string])[]): Palette => ({
  name,
  pigments: entries.map(([pigment, color]) => ({ name: pigment, color })),
});

/**
 * Six pigments each, in a fixed order the recipes rely on: principal dark,
 * principal warm, bright, black, pale, secondary.
 */
export const PALETTES: readonly [Palette, ...Palette[]] = [
  set('Indigo and madder', [
    ['Indigo', '#1d4460'], ['Madder lake', '#9c3328'], ['Yellow ochre', '#d09a3c'],
    ['Lampblack', '#1e2224'], ['Lead white', '#efe4cc'], ['Green earth', '#5d7a5e'],
  ]),
  set('Kyoto sumi', [
    ['Pine-soot sumi', '#232629'], ['Bengara', '#8c3b2e'], ['Kihada yellow', '#c9a75c'],
    ['Lamp sumi', '#33383c'], ['Gofun shell', '#ece6d8'], ['Ai indigo', '#33536b'],
  ]),
  set('Ottoman ebru', [
    ['Lahore indigo', '#1a4f6e'], ['Gülbahar red', '#b23a2c'], ['Orpiment', '#e0ac3a'],
    ['Soot', '#232021'], ['Üstübeç white', '#f1e7cf'], ['Çamlıca earth', '#73472f'],
  ]),
  set('Paris, rue Saint-Jacques', [
    ['Prussian blue', '#173a57'], ['Cochineal', '#a52b3c'], ['Stil de grain', '#d9b24c'],
    ['Ivory black', '#211f22'], ['Chalk', '#f0e8d6'], ['Bice', '#4f8c8a'],
  ]),
  set('Dutch Old', [
    ['Smalt', '#2b4c7c'], ['Vermilion', '#c04a2d'], ['Massicot', '#e1b94f'],
    ['Bone black', '#262322'], ['Lead white', '#f0e6cd'], ['Verdigris', '#3f7d68'],
  ]),
  set('Spanish quarry', [
    ['Umber', '#4b3628'], ['Red ochre', '#964a35'], ['Raw sienna', '#bb8a4b'],
    ['Vine black', '#292726'], ['Calcite', '#ece0cb'], ['Slate', '#5d6b70'],
  ]),
  set('Florentine lake', [
    ['Azurite', '#2d5f88'], ['Kermes', '#8d2841'], ['Giallorino', '#e3c069'],
    ['Walnut ink', '#2f241f'], ['Bianco', '#f2eadb'], ['Malachite', '#5c9274'],
  ]),
  set('Victorian trade', [
    ['Ultramarine', '#2a3f7c'], ['Rose madder', '#b4485a'], ['Chrome yellow', '#e4b23a'],
    ['Drop black', '#1d1f24'], ['Flake white', '#f1eadc'], ['Emerald', '#3e8467'],
  ]),
];

export const PAPER = '#ece4d3';
export const INK = '#172b32';

/** Colours outside the palette are ox gall: clear paper. */
export function pigmentAt(palette: readonly string[], index: number): string {
  return palette[index] ?? PAPER;
}
