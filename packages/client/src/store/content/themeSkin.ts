// How an equipped theme dresses the whole app: the scene behind every screen, panels that let it
// through, and controls built for the theme's tier, from wobbly crayon boxes to lit glass.

/** Boxes that stand on their own. */
const CARDS = ['.ptl .ptl-card', '.ptl .ptl-dialog', '.seat-plate.full', '.hand', '.float-panel', '.menu', '.pt-panel', '.pg-card', '.de-dialog', '.de-popover', '.r-prompt', '.settings-panel', '.net-banner'];
/** Bars and columns that run to the edge of a screen. */
const STRIPS = ['aside.side', '.turn-dock', '.seat-plate.compact', '.st-head', '.st-detail', '.de-bar', '.de-mid', '.de-right', '.de-foot', '.de-tabs', '.de-panes', '.r-stack'];
const BUTTONS = ['.btn', '.mini', '.ptl .ptl-btn', '.ptl-net .ptl-btn', '.st-btn', '.st-tab', '.st-chip', '.de-filter-btn', '.de-toggle-item', '.life-btn'];
const MAIN = ['.btn.accent', '.mini.accent', '.ptl .ptl-btn.primary', '.ptl-net .ptl-btn.primary', '.st-btn.primary', '.st-tab.on', '.r-primary:not(:disabled)'];
const FIELDS = ["input[type='text']", "input[type='search']", "input[type='number']", 'select', 'textarea'];

const list = (items: readonly string[], suffix = ''): string => items.map((s) => `body ${s}${suffix}`).join(',');
const rule = (items: readonly string[], body: string, suffix = ''): string => `${list(items, suffix)}{${body}}`;
const soft = (color: string, percent: number): string => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
const A = 'var(--pt-accent)';
const B = 'var(--pt-accent-2)';

/** Every screen: let the scene through, and keep words readable over it. */
const BASE = [
  '#pt-scene{position:fixed;inset:0;z-index:-1;}',
  'html{background:var(--pt-bg);}',
  'body{background:transparent;}',
  // The store, the XP screen and the deck editor open over the lobby; the lobby steps aside for them.
  'body:has(>.store-layer)>#app,body:has(>.deck-editor-layer)>#app{visibility:hidden;}',
  'body .store-layer,body .deck-editor-layer{background:transparent !important;}',
  `body .ptl{background:${soft('var(--pt-bg)', 16)};}`,
  'body .pt-root{background:transparent;}',
  `body .de{background:${soft('var(--pt-bg)', 38)};}`,
  `body .st-list,body .pg-page,body .st-chests{background:${soft('var(--pt-bg)', 30)};}`,
  `body .hand{background:var(--pt-surface);}`,
  `body .seat-plate.compact{background:var(--pt-surface);}`,
  'body .pg-paste{background:var(--pt-bg);}',
  'body .st-tile{background:var(--pt-bg);}',
  'body h1,body h2,body .ptl h1,body .ptl h2,body .brand{text-shadow:0 2px 6px #000,0 0 18px color-mix(in srgb,var(--pt-accent) 55%,transparent);}',
  'body .ptl h4,body .st-note,body .st-count{text-shadow:0 1px 4px #000;}',
  rule(MAIN, 'color:var(--pt-accent-ink);text-shadow:none;'),
  '::selection{background:var(--pt-accent);color:var(--pt-accent-ink);}',
  '*{scrollbar-color:color-mix(in srgb,var(--pt-accent) 70%,transparent) transparent;}',
  rule(FIELDS, 'border-color:var(--pt-border);'),
  // These are filled by a gradient, which every tier's texture replaces: without this they are clear.
  rule(['.ptl .ptl-card', '.ptl .ptl-dialog'], 'background-color:var(--pt-surface);'),
].join('');

/** A hand that cannot draw a straight corner. */
const WOBBLE = '255px 12px 225px 14px/14px 225px 12px 255px';

const TIERS: readonly string[] = [
  // Crayon: thick waxy outlines, round and crooked, coloured slightly outside the lines.
  [
    rule(CARDS, `border:4px solid ${A};border-radius:${WOBBLE};box-shadow:5px 6px 0 ${soft(B, 55)};background-image:var(--pt-texture);`),
    rule(STRIPS, `border-color:${A};border-width:3px;border-style:solid;background-image:var(--pt-texture);`),
    rule(BUTTONS, `border:3px solid ${B};border-radius:${WOBBLE};box-shadow:2px 3px 0 ${soft(A, 70)};`),
    rule(BUTTONS, 'rotate:-1.4deg;', ':hover:not(:disabled)'),
    rule(MAIN, `background:${A};border-color:${B};`),
    rule(FIELDS, `border:3px dashed ${B};border-radius:${WOBBLE};`),
    rule(['.card', '.de-card', '.st-tile'], 'rotate:0.6deg;', ':nth-child(2n)'),
  ].join(''),
  // Pencil on squared paper: thin double lines and ruled fills.
  [
    rule(CARDS, `border:1.5px solid var(--pt-text-dim);border-radius:${WOBBLE};box-shadow:4px 4px 0 -1px var(--pt-bg),4px 4px 0 0 var(--pt-text-dim);background-image:var(--pt-texture);`),
    rule(STRIPS, 'border-color:var(--pt-text-dim);border-style:solid;background-image:var(--pt-texture);'),
    rule(BUTTONS, `border:1.5px solid var(--pt-text-dim);border-radius:${WOBBLE};box-shadow:2px 2px 0 ${soft('var(--pt-text)', 40)};`),
    rule(BUTTONS, `background-image:repeating-linear-gradient(38deg,transparent 0 4px,${soft(A, 40)} 4px 5px);`, ':hover:not(:disabled)'),
    rule(MAIN, `background:${A};border-color:var(--pt-text);`),
    rule(FIELDS, `border:0;border-bottom:2px solid var(--pt-text-dim);border-radius:0;background:${soft('var(--pt-bg)', 70)};`),
  ].join(''),
  // Studio: clean, flat, one colour line on top.
  [
    rule(CARDS, `border:1px solid var(--pt-border);border-top:3px solid ${A};box-shadow:0 10px 28px rgb(0 0 0 / 45%);background-image:var(--pt-texture);`),
    rule(STRIPS, `border-color:var(--pt-border);box-shadow:inset 0 2px 0 ${soft(A, 70)};`),
    rule(BUTTONS, 'border-color:var(--pt-border);'),
    rule(BUTTONS, `border-color:${A};box-shadow:0 4px 14px ${soft(A, 35)};`, ':hover:not(:disabled)'),
    rule(MAIN, `background:linear-gradient(180deg,color-mix(in srgb,${A} 82%,white),${A});border-color:${A};`),
  ].join(''),
  // Arcade: square corners, hard shadows, bevelled blocks that sink when pressed.
  [
    rule(CARDS, `border:3px solid ${B};border-radius:0;box-shadow:0 0 0 3px #000,8px 8px 0 3px rgb(0 0 0 / 55%);background-image:var(--pt-texture);`),
    rule(STRIPS, `border-color:${B};border-width:2px;border-style:solid;background-image:var(--pt-texture);`),
    rule(BUTTONS, `border:2px solid #000;border-radius:0;box-shadow:inset 2px 2px 0 rgb(255 255 255 / 35%),inset -3px -3px 0 rgb(0 0 0 / 45%),3px 3px 0 #000;text-transform:uppercase;letter-spacing:0.04em;`),
    rule(BUTTONS, `background:${soft(A, 45)};`, ':hover:not(:disabled)'),
    rule(BUTTONS, 'translate:3px 3px;box-shadow:inset 2px 2px 0 rgb(0 0 0 / 45%);', ':active:not(:disabled)'),
    rule(MAIN, `background:${A};`),
    rule(FIELDS, `border:2px solid ${B};border-radius:0;box-shadow:inset 3px 3px 0 rgb(0 0 0 / 45%);`),
    'body h1,body h2,body .ptl h1,body .ptl h2{text-transform:uppercase;text-shadow:3px 3px 0 #000;letter-spacing:0.05em;}',
  ].join(''),
  // Golden: brushed metal, a double gilt frame and jewels in the corners.
  [
    rule(CARDS, `border:2px solid #d6a93f;box-shadow:0 0 0 1px #2a1c04,0 0 0 4px rgb(214 169 63 / 35%),0 16px 40px rgb(0 0 0 / 60%),inset 0 1px 0 rgb(255 255 255 / 25%);background-image:radial-gradient(circle at 9px 9px,${A} 0 3px,#ffe9a8 3px 4px,transparent 5px),radial-gradient(circle at calc(100% - 9px) 9px,${A} 0 3px,#ffe9a8 3px 4px,transparent 5px),var(--pt-texture);`),
    rule(STRIPS, `border-color:#d6a93f;border-style:solid;box-shadow:inset 0 0 0 1px rgb(214 169 63 / 30%);background-image:var(--pt-texture);`),
    rule(BUTTONS, 'border:1px solid #d6a93f;background-image:linear-gradient(180deg,rgb(255 255 255 / 20%),transparent 48%,rgb(0 0 0 / 30%));box-shadow:inset 0 1px 0 rgb(255 255 255 / 28%),0 3px 8px rgb(0 0 0 / 45%);'),
    rule(BUTTONS, `box-shadow:0 0 16px ${soft(A, 70)},inset 0 1px 0 rgb(255 255 255 / 35%);`, ':hover:not(:disabled)'),
    rule(MAIN, `background:linear-gradient(180deg,#fff2bd,${A} 45%,color-mix(in srgb,${A} 65%,black));border-color:#ffe9a8;`),
    rule(FIELDS, 'border-color:#d6a93f;box-shadow:inset 0 2px 6px rgb(0 0 0 / 55%);'),
    'body h1,body h2,body .ptl h1,body .ptl h2{color:#ffeaa6;letter-spacing:0.03em;text-shadow:0 2px 0 #3a2804,0 0 22px rgb(255 205 90 / 55%);}',
  ].join(''),
  // Living: glass over the moving scene, edges lit by a light that keeps changing colour.
  [
    rule(CARDS, `border:1px solid ${soft('white', 26)};backdrop-filter:blur(14px) saturate(1.5);background-image:var(--pt-texture);animation:pt-aura 6s ease-in-out infinite;`),
    rule(STRIPS, `border-color:${soft(A, 55)};backdrop-filter:blur(12px) saturate(1.4);background-image:var(--pt-texture);`),
    rule(BUTTONS, `border-color:${soft('white', 24)};background-image:linear-gradient(105deg,transparent 35%,${soft('white', 26)} 50%,transparent 65%);background-size:260% 100%;background-position:120% 0;transition:background-position 0.5s,box-shadow 0.2s,translate 0.15s;`),
    rule(BUTTONS, `background-position:-20% 0;translate:0 -1px;box-shadow:0 0 20px ${soft(A, 75)},0 0 6px ${B};`, ':hover:not(:disabled)'),
    rule(MAIN, `background:linear-gradient(100deg,${A},${B},${A});background-size:220% 100%;border-color:transparent;animation:pt-flow 4s linear infinite;box-shadow:0 0 18px ${soft(A, 60)};`),
    rule(FIELDS, `background:${soft('var(--pt-bg)', 62)};backdrop-filter:blur(6px);`),
    rule(FIELDS, `box-shadow:0 0 0 3px ${soft(B, 45)},0 0 18px ${soft(B, 55)};`, ':focus'),
    `body h1,body h2,body .ptl h1,body .ptl h2{letter-spacing:0.02em;animation:pt-glow 4s ease-in-out infinite;}`,
    `@keyframes pt-aura{0%,100%{box-shadow:0 0 0 1px ${soft(A, 45)},0 0 26px ${soft(A, 35)},0 18px 44px rgb(0 0 0 / 55%);}50%{box-shadow:0 0 0 1px ${soft(B, 55)},0 0 34px ${soft(B, 45)},0 18px 44px rgb(0 0 0 / 55%);}}`,
    '@keyframes pt-flow{to{background-position:-220% 0;}}',
    `@keyframes pt-glow{0%,100%{text-shadow:0 2px 8px #000,0 0 18px ${A};}50%{text-shadow:0 2px 8px #000,0 0 26px ${B};}}`,
  ].join(''),
];

export const skinCss = (tier: number): string => BASE + TIERS[tier]!;
