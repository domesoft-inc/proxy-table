// A hundred more card backs, twenty-five per theme, including state flags, state outlines, a map of
// the northern province and a few landmarks. All drawn here; nothing is copied from a picture.
import { svgMotif, type Motif } from '../../cosmetics/packs/motifs.js';
import { PACKS, type Flavour } from '../../cosmetics/packs/themes.js';
import { spread, type Rarity } from '../../cosmetics/rarity.js';
import { border, circle, each, grain, group, linear, medallion, metal, path, plaque, poly, radial, rect, rivet, shade, star, svg, text as label, vignette, type Style } from './backArt.js';
import { drawnLater, PATTERNS, type CardBack } from './backKit.js';
import { CRESTS } from './backCrests.js';

interface Drawn {
  name: string;
  blurb: string;
  edge: string;
  /** Everything inside a 200 by 280 card: the drawing, or what makes it when the back is first shown. */
  body: string | (() => string);
}

/** Waves in cloth, so a flag reads as something sewn and hung. */
const folds = (): string =>
  `<defs>${linear('fold', 0, 0, 200, 60, [[0, '#000000', 0.34], [0.14, '#ffffff', 0.2], [0.3, '#000000', 0.22], [0.48, '#ffffff', 0.16], [0.66, '#000000', 0.26], [0.84, '#ffffff', 0.14], [1, '#000000', 0.34]])}</defs>` +
  rect(0, 0, 200, 280, 'url(#fold)') + grain('cloth');

/** A finished card: the art, its material, the theme's border and a name plate. */
const art = (name: string, blurb: string, edge: string, body: string, caption = name.toUpperCase(), ink = '#101018', style: Style = 'liberty', surface = folds()): Drawn => ({
  name,
  blurb,
  edge,
  body: body + surface + vignette(0.55) + border(style, style === 'liberty' ? '#e8bc58' : edge, '#ffffff', 4) + plaque(caption, style === 'liberty' ? '#e8bc58' : edge, ink),
});

// ---- state flags, simplified -----------------------------------------------------------------
const flags: Drawn[] = [
  art('Texas Flag', 'The Lone Star State.', '#ffffff', rect(0, 0, 200, 140, '#ffffff') + rect(0, 140, 200, 140, '#bf0a30') + rect(0, 0, 72, 280, '#002868') + star(36, 140, 26, '#ffffff')),
  art('California Flag', 'The Golden State.', '#ba0c2f', rect(0, 0, 200, 280, '#fbf7ee') + rect(0, 210, 200, 70, '#ba0c2f') + star(36, 44, 18, '#ba0c2f') + path('M52 160 q8 -34 46 -32 q22 -24 42 -10 q22 4 20 22 q-14 -2 -12 12 l6 26 h-12 l-6 -18 q-18 8 -36 2 l-8 16 h-12 l4 -22 q-24 4 -32 4z', '#4a2a12', 2, '#8a5a2b') + rect(46, 180, 112, 8, '#4a7a3a')),
  art('Colorado Flag', 'The Centennial State.', '#ffd700', rect(0, 0, 200, 280, '#ffffff') + rect(0, 0, 200, 93, '#002868') + rect(0, 187, 200, 93, '#002868') + path('M132 98 A52 52 0 1 0 132 182', '#bf0a30', 30) + circle(92, 140, 24, '#ffd700')),
  art('Arizona Flag', 'The Grand Canyon State.', '#ffc72c', rect(0, 0, 200, 140, '#bf0a30') + each(6, (i) => { const a = Math.PI + ((i * 2 + 1) * Math.PI) / 13; const b = a + Math.PI / 13; return poly(`100,140 ${(100 + Math.cos(a) * 240).toFixed(0)},${(140 + Math.sin(a) * 240).toFixed(0)} ${(100 + Math.cos(b) * 240).toFixed(0)},${(140 + Math.sin(b) * 240).toFixed(0)}`, '#ffc72c'); }) + rect(0, 140, 200, 140, '#002868') + star(100, 140, 52, '#b87333')),
  art('New Mexico Flag', 'Land of Enchantment.', '#bf0a30', rect(0, 0, 200, 280, '#ffd700') + circle(100, 130, 22, 'none', 'stroke="#bf0a30" stroke-width="9"') + each(4, (i) => `<g transform="rotate(${i * 90} 100 130)">${each(4, (j) => path(`M${88 + j * 8} 102 V${j === 0 || j === 3 ? 62 : 52}`, '#bf0a30', 5))}</g>`)),
  art('Alaska Flag', 'The Last Frontier.', '#ffb612', rect(0, 0, 200, 280, '#0f204b') + [[40, 190], [62, 172], [82, 160], [88, 132], [116, 112], [120, 82], [138, 92]].map(([x, y]) => star(x!, y!, 9, '#ffb612', 8, 0.45)).join('') + star(162, 44, 17, '#ffb612', 8, 0.45)),
  art('Ohio Flag', 'The Buckeye State.', '#ffffff', rect(0, 0, 200, 280, '#bf0a30') + rect(0, 0, 200, 56, '#bf0a30') + rect(0, 62, 200, 40, '#ffffff') + rect(0, 178, 200, 40, '#ffffff') + poly('0,0 130,140 0,280', '#002868') + circle(46, 140, 26, '#ffffff') + circle(46, 140, 13, '#bf0a30') + [[18, 100], [22, 180], [70, 108], [70, 172]].map(([x, y]) => star(x!, y!, 7, '#ffffff')).join('')),
  art('Maryland Flag', 'The Old Line State.', '#eaab00', rect(0, 0, 100, 140, '#eaab00') + rect(100, 140, 100, 140, '#eaab00') + each(3, (i) => poly(`${i * 34},0 ${i * 34 + 17},0 ${i * 34 + 17},140 ${i * 34},140`, '#1c1c1c') + poly(`${100 + i * 34},140 ${117 + i * 34},140 ${117 + i * 34},280 ${100 + i * 34},280`, '#1c1c1c')) + rect(100, 0, 100, 140, '#ffffff') + rect(0, 140, 100, 140, '#ffffff') + rect(136, 0, 28, 140, '#c8102e') + rect(100, 56, 100, 28, '#c8102e') + rect(36, 140, 28, 140, '#c8102e') + rect(0, 196, 100, 28, '#c8102e')),
  art('South Carolina Flag', 'The Palmetto State.', '#ffffff', rect(0, 0, 200, 280, '#1d2a58') + path('M52 24 A28 28 0 1 0 74 66 A23 23 0 0 1 52 24z', '#ffffff', 1, '#ffffff') + rect(93, 132, 14, 98, '#ffffff') + each(7, (i) => path(`M100 134 q${(i - 3) * 20} -42 ${(i - 3) * 30} ${Math.abs(i - 3) * 10 - 16}`, '#ffffff', 9))),
  art('Tennessee Flag', 'The Volunteer State.', '#ffffff', rect(0, 0, 200, 280, '#cc0000') + rect(170, 0, 8, 280, '#ffffff') + rect(178, 0, 22, 280, '#002d65') + circle(92, 140, 58, '#002d65', 'stroke="#ffffff" stroke-width="7"') + star(92, 108, 19, '#ffffff') + star(66, 158, 19, '#ffffff') + star(118, 158, 19, '#ffffff')),
  art('Alabama Flag', 'The Heart of Dixie.', '#9e1b32', rect(0, 0, 200, 280, '#ffffff') + path('M0 0 L200 280 M200 0 L0 280', '#9e1b32', 36)),
  art('Florida Flag', 'The Sunshine State.', '#f4a300', rect(0, 0, 200, 280, '#ffffff') + path('M0 0 L200 280 M200 0 L0 280', '#bf0a30', 28) + circle(100, 140, 46, '#f4a300', 'stroke="#2e6b3a" stroke-width="6"') + star(100, 140, 30, '#2e6b3a', 12, 0.7)),
  art('Mississippi Flag', 'The Magnolia State.', '#eaaa00', rect(0, 0, 200, 280, '#bf0a30') + rect(36, 0, 128, 280, '#eaaa00') + rect(42, 0, 116, 280, '#00205b') + each(5, (i) => `<ellipse cx="100" cy="110" rx="17" ry="34" fill="#ffffff" transform="rotate(${i * 72} 100 140)"/>`) + circle(100, 140, 13, '#eaaa00')),
  art('Indiana Flag', 'The Hoosier State.', '#eeba30', rect(0, 0, 200, 280, '#002868') + path('M100 204 V128 M88 204 H112', '#eeba30', 10) + path('M100 130 q-16 -18 0 -38 q16 20 0 38z', '#eeba30', 2, '#eeba30') + each(13, (i) => { const a = Math.PI + (i / 12) * Math.PI; return star(100 + Math.cos(a) * 68, 132 + Math.sin(a) * 68, 7, '#eeba30'); })),
  art('Hawaii Flag', 'The Aloha State.', '#ffffff', each(8, (i) => rect(0, i * 35, 200, 35, ['#ffffff', '#c8102e', '#012169'][i % 3]!)) + rect(0, 0, 100, 140, '#012169') + path('M0 0 L100 140 M100 0 L0 140', '#ffffff', 16) + path('M0 0 L100 140 M100 0 L0 140', '#c8102e', 6) + path('M50 0 V140 M0 70 H100', '#ffffff', 26) + path('M50 0 V140 M0 70 H100', '#c8102e', 14)),
  art('North Carolina Flag', 'The Tar Heel State.', '#f1b434', rect(0, 0, 200, 140, '#bf0a30') + rect(0, 140, 200, 140, '#ffffff') + rect(0, 0, 76, 280, '#002868') + star(38, 140, 22, '#ffffff') + rect(8, 92, 60, 12, '#f1b434') + rect(8, 176, 60, 12, '#f1b434')),
  art('Delaware Flag', 'The First State.', '#ffdfa0', rect(0, 0, 200, 280, '#76a5af') + poly('100,54 172,140 100,226 28,140', '#ffdfa0') + star(100, 140, 40, '#bf0a30') + label('DEC. 7, 1787', 100, 222, 13, '#1c2a3a')),
];

// ---- state outlines, rough -------------------------------------------------------------------
const outline = (name: string, blurb: string, ground: string, fill: string, edge: string, points: string, mark: [number, number]): Drawn => {
  const at = points.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
  const lines = each(9, (i) => path(`M-10 ${30 + i * 28} C40 ${8 + i * 31} 90 ${58 + i * 24} 140 ${26 + i * 29} S200 ${44 + i * 27} 214 ${30 + i * 28}`, '#ffffff', 0.7, 'none', 'opacity="0.2"'));
  const rose = group('translate(166 204)', circle(0, 0, 16, 'none', `stroke="${edge}" stroke-width="0.8"`) + star(0, 0, 19, edge, 4, 0.2) + group('rotate(45)', star(0, 0, 12, shade(edge, -0.3), 4, 0.22)) + label('N', 0, -20, 8, edge));
  return art(
    name,
    blurb,
    edge,
    `<defs>${radial('land', 90, 110, 130, [[0, shade(fill, 0.4)], [0.55, fill], [1, shade(fill, -0.55)]])}</defs>` + rect(0, 0, 200, 280, ground) + PATTERNS.grid('#ffffff14') + lines +
      group('translate(5 8)', poly(points, '#000000', 'opacity="0.55"')) + poly(points, 'url(#land)', `stroke="${edge}" stroke-width="3.4" stroke-linejoin="round"`) + poly(points, 'none', 'stroke="#000000" stroke-width="0.9" stroke-linejoin="round"') +
      at.map(([x, y], i) => (i % 2 ? '' : circle(x, y, 1.6, edge))).join('') +
      group(`translate(${mark[0]} ${mark[1]})`, circle(0, 0, 14, 'none', `stroke="${edge}" stroke-width="1" stroke-dasharray="2 2"`) + star(0, 0, 10, edge, 5, 0.42, 'stroke="#000000" stroke-width="1"')) + rose +
      label(name.replace(' Outline', '').toUpperCase(), 100, 36, 17, edge, 'letter-spacing="3" stroke="#000000" stroke-width="3" paint-order="stroke"'),
    'STATE SURVEY',
    ground,
    'liberty',
    grain('parchment', 11),
  );
};

const outlines: Drawn[] = [
  outline('Texas Outline', 'Drawn from the Red River to the Rio Grande.', '#2a1408', '#bf0a30', '#ffd9a0', '70,50 104,50 104,96 132,104 160,106 172,118 176,150 162,170 138,186 126,200 128,226 110,220 92,190 76,178 66,190 52,176 30,152 20,134 70,134', [118, 158]),
  outline('Florida Outline', 'Panhandle and all.', '#06303a', '#f4a300', '#e8fbff', '22,76 96,72 100,82 140,80 148,74 160,108 176,140 180,180 170,212 156,214 144,194 130,168 132,148 112,128 90,110 68,116 52,108 22,108', [138, 112]),
  outline('California Outline', 'The long coast.', '#0d1c48', '#ffc72c', '#ffffff', '44,44 100,44 100,108 160,196 156,214 160,230 114,234 110,218 86,200 62,188 56,158 46,140 40,112 34,88 44,66', [66, 110]),
  outline('Nevada Outline', 'The Silver State.', '#14181f', '#c9d3e2', '#ffd23f', '48,56 156,56 156,186 148,192 144,226 48,126', [78, 100]),
  outline('Oklahoma Outline', 'Where the wind sweeps.', '#24030a', '#d9a050', '#fff0d0', '20,108 180,108 186,184 160,180 140,188 112,182 90,176 80,168 80,128 20,128', [130, 140]),
  outline('Idaho Outline', 'Famous for more than potatoes.', '#0c2415', '#8fd08a', '#f4f0c0', '76,36 96,36 96,72 108,90 106,112 122,134 132,128 140,138 158,138 158,220 58,220 58,160 68,142 68,130 76,118', [96, 188]),
];

// ---- landmarks and Americana -----------------------------------------------------------------
const marks: Drawn[] = [
  art('Mount Faces', 'Four very patient heads.', '#e8e0d0', rect(0, 0, 200, 280, '#5a9ae0') + poly('0,280 0,170 34,80 62,110 96,70 128,100 160,74 200,150 200,280', '#8a8478') + [46, 84, 122, 160].map((x, i) => circle(x, 130 + (i % 2) * 10, 17, '#b8b0a2') + path(`M${x - 8} ${126 + (i % 2) * 10} h5 M${x + 3} ${126 + (i % 2) * 10} h5 M${x} ${128 + (i % 2) * 10} v10 M${x - 6} ${143 + (i % 2) * 10} h12`, '#5a544a', 2.4)).join('') + poly('0,280 0,206 200,190 200,280', '#2f5a34'), 'THE MOUNTAIN'),
  art('Golden Gate', 'Fog rolls in at five.', '#ff6a3a', rect(0, 0, 200, 280, '#2a4a7a') + circle(150, 62, 24, '#ffd090') + rect(0, 180, 200, 100, '#123456') + each(2, (i) => rect(46 + i * 100, 60, 12, 150, '#c0362c') + path(`M${46 + i * 100} 90 h12 M${46 + i * 100} 130 h12`, '#8a241c', 4)) + path('M0 150 Q26 140 52 62 Q102 200 152 62 Q176 140 200 150', '#c0362c', 5) + each(13, (i) => path(`M${58 + i * 7.3} ${(104 + Math.sin((i / 12) * Math.PI) * 56).toFixed(0)} V172`, '#c0362c', 1.4)) + rect(0, 170, 200, 9, '#c0362c'), 'THE BRIDGE'),
  art('Grand Canyon Rim', 'Do not lean over.', '#ffb060', rect(0, 0, 200, 280, '#ffcf90') + circle(100, 80, 30, '#fff2c0') + poly('0,110 40,108 60,150 70,200 96,240 0,280', '#a8401f') + poly('200,116 156,114 140,160 126,208 104,240 200,280', '#8a2f18') + poly('0,160 44,166 70,200 96,240 0,280', '#c86030') + poly('0,280 96,240 104,240 200,280', '#5a3a6a') + path('M100 244 q-8 14 6 36', '#5ad0e0', 5)),
  art('Gateway Arch', 'Door to the West.', '#e8ecf4', rect(0, 0, 200, 280, '#141a3a') + each(30, (i) => circle((i * 67) % 200, (i * 41) % 170, 1.2, '#ffffff')) + path('M34 232 C46 30 154 30 166 232', '#c9d3e2', 13) + path('M34 232 C46 30 154 30 166 232', '#ffffff', 3) + rect(0, 228, 200, 52, '#0a3340')),
  art('Lady of the Harbor', 'She holds it up all night.', '#7fc9a8', rect(0, 0, 200, 280, '#0d1c48') + each(14, (i) => { const a = (i / 14) * Math.PI * 2; return path(`M134 66 l${(Math.cos(a) * 90).toFixed(0)} ${(Math.sin(a) * 90).toFixed(0)}`, '#ffffff14', 8); }) + poly('66,240 76,150 92,118 112,118 130,240', '#7fc9a8') + circle(100, 104, 17, '#7fc9a8') + each(5, (i) => path(`M100 92 l${(i - 2) * 13} ${-22 + Math.abs(i - 2) * 6}`, '#7fc9a8', 5)) + path('M108 128 L134 84', '#7fc9a8', 11) + poly('126,82 142,82 138,92 130,92', '#d9a050') + path('M134 80 q-14 -18 0 -36 q16 20 0 36z', '#ffb22e', 2, '#ffd23f'), 'LIBERTY'),
  art('Thirteen Stars', 'Where it started.', '#ffffff', each(13, (i) => rect(0, i * 21.6, 200, 21.6, i % 2 ? '#ffffff' : '#b22234')) + rect(0, 0, 200, 151, '#3c3b6e') + each(13, (i) => { const a = (i / 13) * Math.PI * 2 - Math.PI / 2; return star(100 + Math.cos(a) * 52, 76 + Math.sin(a) * 52, 9, '#ffffff'); }), '1776'),
];

// ---- the northern province -------------------------------------------------------------------
const HOLDS: [string, number, number][] = [['Solitude', 62, 62], ['Winterhold', 140, 54], ['Windhelm', 154, 98], ['Dawnstar', 104, 62], ['Markarth', 38, 140], ['Whiterun', 100, 134], ['Morthal', 72, 96], ['Riften', 160, 190], ['Falkreath', 70, 184]];
const provinceMap = (name: string, blurb: string, paper: string, ink: string, sea: string, edge: string): Drawn => {
  const coast = 'M22 62 Q30 44 44 46 Q52 30 70 40 Q88 24 104 40 Q120 30 130 44 Q158 30 178 58 Q170 74 186 86 Q192 108 176 130 Q196 158 178 174 Q188 200 170 208 Q150 232 124 214 Q100 224 82 212 Q56 232 36 204 Q18 196 26 176 Q10 162 22 140 Q8 118 20 104 Q10 82 22 62Z';
  const mountain = (x: number, y: number, s: number): string =>
    poly([x - s, y + s * 0.7, x, y - s, x + s, y + s * 0.7], paper, `stroke="${ink}" stroke-width="1"`) + poly([x, y - s, x + s, y + s * 0.7, x + s * 0.2, y + s * 0.7, x + s * 0.1, y], ink, 'opacity="0.55"') + path(`M${x - s * 0.34} ${y - s * 0.3} l${s * 0.2} ${s * 0.2} l${s * 0.16} ${-s * 0.2} l${s * 0.18} ${s * 0.16}`, ink, 0.7);
  const tree = (x: number, y: number): string => poly([x - 3, y + 3, x, y - 5, x + 3, y + 3], ink, 'opacity="0.7"') + path(`M${x} ${y + 3} v2.4`, ink, 0.9);
  const ranges: [number, number, number][] = [[40, 96, 8], [50, 104, 6], [34, 112, 7], [44, 120, 9], [118, 80, 7], [130, 90, 9], [142, 80, 6], [172, 120, 8], [166, 134, 6], [96, 188, 8], [110, 182, 10], [124, 192, 7], [56, 156, 6], [82, 168, 7]];
  const woods: [number, number][] = [[56, 182], [64, 188], [50, 190], [60, 196], [72, 194], [148, 170], [156, 176], [142, 178], [150, 184], [86, 80], [94, 86], [78, 84], [132, 154], [140, 160]];
  return art(
    name,
    blurb,
    edge,
    rect(0, 0, 200, 280, sea) + each(34, (i) => path(`M${(i * 47) % 196} ${(i * 83) % 226 + 14} q4 -3 8 0 t8 0`, paper, 0.7, 'none', 'opacity="0.45"')) +
      path(coast, '#000000', 7, 'none', 'opacity="0.35"') + path(coast, ink, 2.2, paper) + path(coast, ink, 0.6, 'none', 'transform="translate(100 130) scale(1.045) translate(-100 -130)" opacity="0.6"') +
      path('M112 186 Q108 160 100 140 Q88 124 92 104 Q96 84 84 66 Q76 52 80 40 M100 140 Q122 128 134 112 Q150 104 186 94 M134 156 Q150 168 160 190 Q166 202 178 206', sea, 2.6) +
      ranges.map(([x, y, s]) => mountain(x, y, s)).join('') + woods.map(([x, y]) => tree(x, y)).join('') +
      path('M100 134 L62 66 M100 134 L140 58 M100 134 L154 100 M100 134 L38 140 M100 134 L70 184 M100 134 L160 190 M62 66 L104 62 L140 58 L154 98 M38 140 L72 96', ink, 0.8, 'none', 'stroke-dasharray="3 2.4" opacity="0.8"') +
      HOLDS.map(([hold, x, y]) => (hold === 'Whiterun' ? star(x, y, 7, ink, 8, 0.5) : rect(x - 3, y - 3, 6, 6, ink) + poly([x - 4.4, y - 3, x, y - 8.4, x + 4.4, y - 3], ink)) + label(hold, x, y + 13.5, 8.6, ink, `stroke="${paper}" stroke-width="2.6" paint-order="stroke"`)).join('') +
      group('translate(172 222)', circle(0, 0, 14, paper, `stroke="${ink}" stroke-width="1"`) + star(0, 0, 17, ink, 4, 0.2) + group('rotate(45)', star(0, 0, 11, ink, 4, 0.22)) + label('N', 0, -19, 8, paper)) +
      path('M30 222 q6 -12 12 0 t12 0 t10 -4 q4 -7 9 -3 q-2 5 -7 4', ink, 2.6) + circle(71, 214, 0.9, paper) +
      rect(44, 23, 112, 18, paper, `stroke="${ink}" stroke-width="1.4" rx="3"`) + label('SKYRIM', 100, 36.5, 13, ink, 'letter-spacing="5"'),
    'THE NINE HOLDS',
    sea,
    'nordic',
    grain('parchment', 5),
  );
};

/** The whole empire: an original chart of its nine provinces. */
const empireMap = (): Drawn => {
  const lands: [string, string, string, number, number][] = [
    ['High Rock', 'M18 62 L52 48 L66 66 L58 92 L30 96 L14 82Z', '#c8b078', 40, 76], ['Skyrim', 'M52 48 L96 40 L136 52 L130 90 L96 96 L58 92 L66 66Z', '#a8b8b0', 96, 72],
    ['Morrowind', 'M136 52 L170 44 L188 76 L182 132 L156 140 L138 118 L130 90Z', '#b89870', 160, 94], ['Hammerfell', 'M14 82 L30 96 L58 92 L62 130 L44 156 L20 146 L10 112Z', '#d8b878', 37, 120],
    ['Cyrodiil', 'M58 92 L96 96 L130 90 L138 118 L128 160 L94 172 L62 160 L62 130Z', '#c8a868', 98, 132], ['Valenwood', 'M44 156 L62 130 L62 160 L94 172 L84 208 L54 206 L36 184Z', '#98b070', 62, 188],
    ['Elsweyr', 'M94 172 L128 160 L142 188 L122 214 L84 208Z', '#d8c088', 112, 190], ['Black Marsh', 'M138 118 L156 140 L182 132 L186 180 L160 214 L142 188 L128 160Z', '#8aa080', 160, 170],
    ['Summerset', 'M14 186 L30 180 L38 200 L28 220 L12 208Z', '#d8d0a0', 27, 226],
  ];
  return art(
    'Map of the Empire',
    'Nine provinces and a great many opinions.',
    '#e8c890',
    rect(0, 0, 200, 280, '#3f5f6a') + each(40, (i) => path(`M${(i * 53) % 194} ${(i * 89) % 232 + 12} q4 -3 8 0 t8 0`, '#e8d8b0', 0.7, 'none', 'opacity="0.4"')) +
      lands.map(([, d, fill]) => path(d, '#000000', 5, 'none', 'opacity="0.3"') + path(d, '#3a2408', 1.4, fill)).join('') +
      lands.map(([land, , , x, y]) => label(land, x, y, land.length > 9 ? 7 : 8, '#2a1804', 'stroke="#f4e8c0" stroke-width="2" paint-order="stroke"')).join('') +
      path('M96 100 Q104 118 98 138 Q92 154 100 170', '#3f5f6a', 2) + circle(98, 112, 5, '#3f5f6a') + star(98, 112, 4, '#f4e8c0', 8, 0.4) +
      [[84, 56], [92, 60], [104, 54], [112, 62], [70, 74], [150, 72], [44, 66], [78, 148]].map(([x, y]) => poly([x! - 4, y! + 9, x!, y! + 1, x! + 4, y! + 9], '#5a4420', 'opacity="0.6"')).join('') +
      group('translate(170 232)', star(0, 0, 18, '#e8d8b0', 4, 0.2) + group('rotate(45)', star(0, 0, 11, '#c8a868', 4, 0.22))) +
      rect(52, 23, 96, 18, '#e8d8b0', 'stroke="#3a2408" stroke-width="1.4" rx="3"') + label('TAMRIEL', 100, 36.5, 12, '#2a1804', 'letter-spacing="4"'),
    'THE EMPIRE',
    '#3a2408',
    'nordic',
    grain('parchment', 8),
  );
};

const maps: Drawn[] = [
  provinceMap('Map of the North', 'Nine holds, one very long walk.', '#e8d8b0', '#4a3418', '#6a8a9a', '#e8c890'),
  provinceMap('Night Map', 'Read by torchlight.', '#1c2438', '#c8d8f4', '#0a0e1a', '#9ab0ff'),
  provinceMap('War Map', 'Someone has been sticking pins in it.', '#d8b88a', '#7a1a14', '#3a1a10', '#ff6a4a'),
];

// ---- jerseys ---------------------------------------------------------------------------------
const jersey = (name: string, number: number, body: string, trim: string, ground: string, team: string): Drawn => {
  const shirt = 'M58 48 L80 46 Q84 66 100 66 Q116 66 120 46 L142 48 Q138 92 162 108 L156 222 Q100 234 44 222 L38 108 Q62 92 58 48Z';
  const court = poly([0, 226, 200, 226, 236, 280, -36, 280], '#b8742e') + each(13, (i) => path(`M${i * 17 - 2} 226 L${i * 24 - 46} 280`, '#5a2f0c', 0.8)) + path('M0 232 H200 M62 232 L48 280 M138 232 L152 280', '#ffffff', 1.6) + `<ellipse cx="100" cy="252" rx="34" ry="13" fill="none" stroke="#ffffff" stroke-width="1.4"/>`;
  const lamps = each(4, (i) => { const x = 28 + i * 48; return poly([x - 4, 8, x + 4, 8, x + 34, 196, x - 34, 196], '#ffffff', 'opacity="0.05"') + circle(x, 10, 9, '#ffffff', 'opacity="0.18"') + circle(x, 10, 3.6, '#ffffff'); });
  return art(
    name,
    `Number ${number}, hung where it belongs.`,
    trim,
    `<defs>${radial('cloth', 90, 100, 120, [[0, shade(body, 0.28)], [0.6, body], [1, shade(body, -0.45)]])}<pattern id="mesh" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="0.9" fill="#000000" opacity="0.32"/></pattern></defs>` +
      rect(0, 0, 200, 280, ground) + each(90, (i) => circle((i * 37) % 200, 120 + ((i * 53) % 104), 2.2, i % 3 ? '#ffffff' : trim, 'opacity="0.13"')) + lamps + court +
      path('M100 20 V34 M70 42 L100 30 L130 42', '#c9d3e2', 3) + group('translate(5 7)', path(shirt, 'none', 0, '#000000', 'opacity="0.5"')) +
      path(shirt, '#000000', 9, 'url(#cloth)') + path(shirt, trim, 6) + path(shirt, 'url(#mesh)', 0, 'url(#mesh)') + path(shirt, body, 1.6) +
      path('M62 56 Q66 94 46 112 M138 56 Q134 94 154 112 M50 210 Q100 222 150 210', trim, 3) + path('M66 130 Q74 170 68 214 M134 130 Q126 170 132 214', '#000000', 5, 'none', 'opacity="0.14"') +
      label(team, 100, 102, 17, trim, 'stroke="#000000" stroke-width="3" paint-order="stroke" letter-spacing="1.5"') +
      label(String(number), 103, 190, 72, '#000000', 'opacity="0.45"') + label(String(number), 100, 186, 72, '#ffffff', `stroke="${trim}" stroke-width="4" paint-order="stroke"`),
    'IN THE RAFTERS',
    ground,
    'court',
    grain('cloth', 2),
  );
};

const jerseys: Drawn[] = [
  jersey('Retired 23', 23, '#c8102e', '#ffffff', '#1a0a0c', 'GOAT'),
  jersey('Retired 24', 24, '#552583', '#fdb927', '#14081f', 'MAMBA'),
  jersey('Retired 30', 30, '#1d428a', '#ffc72c', '#08122e', 'SPLASH'),
  jersey('Retired 33', 33, '#007a33', '#ffffff', '#04180c', 'LEGEND'),
  jersey('Retired 34', 34, '#00471b', '#eee1c6', '#061408', 'FREAK'),
  jersey('Retired 41', 41, '#00538c', '#b8c4ca', '#061828', 'FADEAWAY'),
  jersey('Retired 0', 0, '#007ac1', '#ef3b24', '#08182a', 'MOTOR'),
  jersey('Retired 3', 3, '#000000', '#e56020', '#201008', 'ANSWER'),
];

// ---- sigils and patterns ---------------------------------------------------------------------
type Look = [name: string, pattern: keyof typeof PATTERNS, motif: Motif, ink: number];
const LOOKS: Record<'magic' | 'scrolls' | 'hoops' | 'usa', Look[]> = {
  magic: [
    ['Library Seal', 'diamonds', 'scroll', 0], ['Blue Deep', 'waves', 'droplet', 1], ['Void Sigil', 'rings', 'eye', 2], ['Fire Adept', 'burst', 'flame', 3], ['Wild Heart', 'scales', 'leaf', 4], ['Fae Mirror', 'sparkles', 'moon', 5], ['Silver Ward', 'hexes', 'blade', 6], ['Aether Lens', 'grid', 'orb', 7],
    ['Five Colours', 'rays', 'mana', 0], ['Crystal Court', 'diamonds', 'crystal', 1], ['Rune Circle', 'rings', 'rune', 2], ['Bone Ledger', 'checks', 'skull', 3], ['Alchemist', 'dots', 'potion', 4], ['Sun Temple', 'burst', 'sun', 0], ['Star Charter', 'sparkles', 'crystal', 5], ['Planar Gate', 'rings', 'orb', 7],
    ['Grave Moon', 'sparkles', 'skull', 6], ['Ember Script', 'diagonal', 'rune', 3], ['Verdant Seal', 'hexes', 'leaf', 4], ['Tide Glyph', 'waves', 'rune', 1], ['Oracle', 'rays', 'eye', 2], ['Blademaster', 'chevrons', 'blade', 6], ['Mythic Sun', 'rays', 'sun', 0], ['Soul Lantern', 'dots', 'flame', 7], ['Grand Grimoire', 'diamonds', 'scroll', 2],
  ],
  scrolls: [
    ['Dragonborn Seal', 'burst', 'wyrm', 1], ['Iron Guard', 'checks', 'ironshield', 0], ['Soul Trapped', 'hexes', 'soulgem', 4], ['Septim Hoard', 'dots', 'septim', 3], ['Gate of Oblivion', 'rings', 'gate', 1], ['Throat of the World', 'sparkles', 'peak', 2], ['Companion Axe', 'chevrons', 'axe', 0], ['Nine Divines', 'rays', 'sigil', 3],
    ['Helm of the North', 'diagonal', 'helm', 6], ['Sweetroll Royal', 'dots', 'sweetroll', 3], ['Moonlit Hunt', 'sparkles', 'wolf', 2], ['Cheese Sigil', 'hexes', 'cheese', 3], ['Ranger Mark', 'diagonal', 'arrow', 5], ['Watchfire', 'burst', 'torch', 1], ['Daedric Mark', 'scales', 'sigil', 1], ['Ancient Wyrm', 'scales', 'wyrm', 7],
  ],
  hoops: [
    ['Hardwood Classic Back', 'court', 'ball', 0], ['Royal Court Floor', 'court', 'crown', 1], ['Blue Chip', 'court', 'hoop', 2], ['Red Zone Ball', 'burst', 'ball', 3], ['Mint Condition', 'court', 'trophy', 4], ['Clean Sheet', 'grid', 'playbook', 5], ['Night Slam', 'rays', 'dunker', 6], ['Gold Ring', 'sparkles', 'ring', 7],
    ['Fresh Pair', 'checks', 'sneaker', 3], ['Ref Room', 'diagonal', 'whistle', 5], ['Twenty Four Seconds', 'grid', 'clock', 2], ['Number One Fan', 'dots', 'finger', 0], ['Jersey Wall', 'diamonds', 'jersey', 1], ['Above the Rim', 'burst', 'hoop', 0], ['Dunk Contest', 'rays', 'dunker', 3], ['Banner Season', 'chevrons', 'trophy', 7], ['Playground Legend', 'waves', 'ball', 4],
  ],
  usa: [
    ['Bald Eagle Seal', 'burst', 'eagle', 2], ['Bell of Freedom', 'rings', 'bell', 3],
  ],
};

const sigil = (flavour: keyof typeof LOOKS, [name, pattern, motif, at]: Look, tier = 4): Drawn => {
  const [bright, second, dark] = PACKS[flavour].inks[at]!;
  const style: Style = flavour === 'magic' ? 'arcane' : flavour === 'scrolls' ? 'nordic' : flavour === 'hoops' ? 'court' : 'liberty';
  const surface = flavour === 'scrolls' ? 'stone' : flavour === 'hoops' ? 'leather' : flavour === 'usa' ? 'cloth' : 'velvet';
  const crest = CRESTS[name];
  // Drawn when the back is first shown: these are most of the backs, and few are ever on a table.
  const body = (): string => {
    const ground = `<defs>${radial('bg', 100, 130, 190, [[0, shade(dark, 0.16)], [0.7, dark], [1, shade(dark, -0.6)]])}</defs>` + rect(0, 0, 200, 280, 'url(#bg)');
    const emblem = `<defs>${metal('em', bright, 40)}${metal('em2', second, 40)}</defs>` + svgMotif(motif, 0, 0, 40, 'url(#em)', 'url(#em2)');
    // A northern crest sits on a shield of forged plates that fills the card.
    const centre = crest
      ? path('M100 36 L164 64 L172 148 Q160 208 100 244 Q40 208 28 148 L36 64Z', '#000000', 7, shade(dark, -0.35)) + path('M100 36 L164 64 L172 148 Q160 208 100 244 Q40 208 28 148 L36 64Z', shade(bright, -0.4), 2.4) +
        path('M100 46 L156 70 L162 146 Q150 198 100 232 Q50 198 38 146 L44 70Z', second, 0.9, 'none', 'opacity="0.7"') + [[100, 41], [161, 68], [39, 68], [166, 146], [34, 146], [136, 216], [64, 216]].map(([x, y]) => rivet(x!, y!, 2.8, bright)).join('') +
        group('translate(100 138) scale(0.92)', crest(bright, second))
      : medallion(style, emblem, dark, bright, second, tier);
    const texts = style === 'court' ? PATTERNS.court(bright) : PATTERNS[pattern](bright);
    return (
      ground + group('translate(0 0)', texts, `opacity="${style === 'court' ? 0.16 : 0.12}"`) + grain(surface, 3 + at) + vignette(0.7) + centre + border(style, bright, second, tier) +
      (crest ? '' : [[100, 40], [100, 232]].map(([x, y]) => circle(x!, y!, 13, shade(dark, -0.3), `stroke="${bright}" stroke-width="1.6"`) + svgMotif(motif, x!, y!, 9, second, bright)).join('')) +
      (crest ? plaque(name.toUpperCase(), bright, shade(dark, -0.3)) : '')
    );
  };
  return { name, blurb: crest ? `${name}, forged for the northern holds.` : `${name} on ${surface}.`, edge: bright, body };
};

const of = (flavour: Flavour, list: Drawn[]) => list.map((drawn) => ({ ...drawn, flavour }));

const CAST: (Drawn & { flavour?: Flavour })[] = [
  ...of('magic', LOOKS.magic.map((l) => sigil('magic', l))),
  ...of('scrolls', [...maps, empireMap(), ...LOOKS.scrolls.filter((l) => l[0] !== 'Ancient Wyrm').map((l) => sigil('scrolls', l))]),
  ...of('hoops', [...jerseys, ...LOOKS.hoops.map((l) => sigil('hoops', l))]),
  ...of('usa', [...flags, ...outlines, ...marks, ...LOOKS.usa.map((l) => sigil('usa', l))]),
];

const rarities = spread(CAST.length);

export const PACK_BACKS: readonly CardBack[] = CAST.map((drawn, i) => {
  const rarity: Rarity = rarities[(i * 7 + 4) % CAST.length]!;
  const { body } = drawn;
  return drawnLater(
    {
      id: `back-${drawn.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: drawn.name,
      flavour: drawn.flavour!,
      rarity,
      blurb: drawn.blurb,
      edge: drawn.edge,
    },
    () => svg(typeof body === 'string' ? body : body()),
  );
});
