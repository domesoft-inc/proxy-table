// The fix tool's forms: every kind of fix the engine has, built from a filled-in form and sent to a
// real game (the server's rules host run in the page). Each one is accepted, or refused for a reason
// of the game (never as a malformed action).
import type { FixKind, FixOp } from '@proxytable/rules';
import { describe, expect, it } from 'vitest';
import { flush } from '../../testing/rulesKit.js';
import { rulesWorld } from '../../testing/rulesRoomKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import type { ClientMsg } from '@proxytable/shared';
import { STEPS } from '@proxytable/rules';
import { buildFixOp, FIX_FORMS, FIX_KINDS, parseMana, STEP_LIST } from './fixOps.js';
import { translateManual } from './translate.js';

useFakeDom();

/** Seat 0's first main phase with a land and a creature on the battlefield (put there by fixes). */
async function board() {
  const w = await rulesWorld(2, 3);
  await w.start();
  await w.playUntil((v) => v.stage === 'playing' && v.turn.step === 'main1' && v.turn.priority === v.turn.active);
  const a = w.view(0).turn.active;
  const me = w.seats[a]!;
  for (const want of [/Plains|Island|Forest|Swamp/, /Recruit|Adept|Whisperer|Keeper|Warden/]) {
    const card = w.view(a).hand.find((o) => want.test(o.def?.name ?? ''));
    if (card) {
      me.rules.fix({ op: 'move', obj: card.id, to: 'battlefield', pos: 'top', controller: a, tapped: false });
      await flush();
    }
  }
  return { w, a, me };
}

describe('the fix forms', () => {
  it('cover every fix the engine has', () => {
    // FixKind in actions.ts; a kind added there without a form shows up here.
    const all: FixKind[] = [
      'move', 'tap', 'counters', 'damage', 'choice', 'pt', 'keyword', 'control', 'attach', 'transform', 'merge', 'split', 'removeFromCombat', 'addAttacker', 'addBlocker',
      'removeStackItem', 'addStackItem', 'token', 'life', 'commanderDamage', 'commanderCasts', 'addMana', 'draw', 'mill', 'shuffle', 'reveal', 'look',
      'setStep', 'setPriority', 'dayNight', 'reaskPrompt', 'undoVerdict', 'endGame', 'monarch', 'mark', 'haunt', 'encode', 'initiative', 'dungeon', 'dungeonDone', 'speed', 'blessing', 'story', 'emblem', 'removeEmblem', 'duplicateToken', 'separate',
    ];
    expect([...FIX_KINDS].sort()).toEqual([...all].sort());
    for (const kind of FIX_KINDS) expect(FIX_FORMS[kind]!.label).not.toBe('');
  });

  it('builds the ops the engine expects from typed values', () => {
    expect(buildFixOp('life', { seat: 1, set: '33' }, 0)).toEqual({ op: 'life', seat: 1, set: 33 });
    expect(buildFixOp('draw', {}, 2)).toEqual({ op: 'draw', seat: 2, n: 1 });
    expect(buildFixOp('addMana', { seat: 0, mana: 'g g c' }, 0)).toEqual({ op: 'addMana', seat: 0, mana: ['G', 'G', 'C'] });
    expect(buildFixOp('tap', { obj: 'o1' }, 0)).toEqual({ op: 'tap', obj: 'o1', tapped: true });
    expect(buildFixOp('counters', { on: { obj: 'o1' }, kind: 'charge', delta: -2 }, 0)).toEqual({ op: 'counters', on: { obj: 'o1' }, kind: 'charge', delta: -2 });
    expect(buildFixOp('endGame', { winners: [1] }, 0)).toEqual({ op: 'endGame', winners: [1] });
    expect(parseMana('{W}{U}x')).toEqual(['W', 'U']);
    const token = buildFixOp('token', { name: 'Spirit', typeLine: 'Token Creature — Spirit', ptText: '1/1', controller: 1, n: 2 }, 0);
    expect(token).toMatchObject({ op: 'token', controller: 1, n: 2, tapped: false, def: { values: { name: 'Spirit', types: ['creature'], subtypes: ['Spirit'], power: { n: 1, star: false }, toughness: { n: 1, star: false } } } });
  });

  it('makes a token whose name is no card of the room (the form as it opens: a Soldier)', async () => {
    const { w, a, me } = await board();
    const form = FIX_FORMS.token!;
    const values: Record<string, unknown> = {};
    for (const f of form.fields) values[f.key] = f.initial ?? (f.kind === 'seat' ? a : f.kind === 'int' ? 0 : false);
    const op = buildFixOp('token', values, a);
    expect(op).toMatchObject({ op: 'token', def: { def: null, values: { name: 'Soldier', power: { n: 1 } } } });
    const before = w.view(a).battlefield.length;
    me.rules.refusal = null;
    me.rules.fix(op);
    await flush();
    expect(me.rules.refusal).toBeNull();
    expect(w.view(a).battlefield.length).toBe(before + 1);
  });

  it('goes back to the first main phase from the attack, by the form and by the turn bar', async () => {
    for (const how of ['form', 'bar'] as const) {
      const { w, a, me } = await board();
      await w.playUntil((v) => v.turn.step === 'declareAttackers' && v.turn.active === a);
      const before = w.view(a);
      const op = how === 'form'
        ? buildFixOp('setStep', { step: 'main1', active: null }, a)
        : (translateManual({ t: 'phase', phase: 'Main1' } as ClientMsg, before) as unknown as { action: { op: FixOp } }).action.op;
      expect(op).toEqual({ op: 'setStep', step: 'main1', active: null });
      me.rules.refusal = null;
      me.rules.fix(op);
      await flush();
      expect(me.rules.refusal).toBeNull();
      const v = w.view(a);
      expect(v.turn).toMatchObject({ step: 'main1', active: a, priority: a });
      expect(v.myPrompt).toBeNull();
      expect(v.combat).toBeNull();
      expect(v.myActions.some((h) => h.action.t === 'pass')).toBe(true);
    }
  });

  it('offers every step of the turn', () => {
    expect([...STEP_LIST]).toEqual([...STEPS]);
  });

  it('a Treasure made by the token menu or typed in the form can be sacrificed for mana', async () => {
    const { w, a, me } = await board();
    // The token menu: the player's own database entry, which the room was never sent.
    const entry = { name: 'Treasure Token', typeLine: 'Token Artifact \u{2014} Treasure', mainType: 'Artifact', manaCost: '', cmc: 0, colors: [], colorIdentity: [],
      text: '{T}, Sacrifice this token: Add one mana of any color.', layout: 'normal', side: 'front', isToken: true, related: [], printings: [] } as const;
    const menu = translateManual({ t: 'token', ref: { name: entry.name, set: '', num: '' } } as ClientMsg, w.view(a), { card: () => entry as never });
    expect(menu).toMatchObject({ kind: 'action', action: { t: 'fix', op: { op: 'token', def: { values: { abilities: [{ kind: 'activated', mana: true, conf: 'understood' }] } } } } });
    const typed = buildFixOp('token', { name: 'Treasure', typeLine: 'Token Artifact \u{2014} Treasure', ptText: '', text: '', controller: a, n: 1 }, a);
    const withText = buildFixOp('token', { name: 'Test Idol', typeLine: 'Token Artifact', ptText: '', text: '{T}: Add {C}.', controller: a, n: 1 }, a);
    for (const op of [menu.kind === 'action' && menu.action.t === 'fix' ? menu.action.op : null, typed, withText]) {
      const before = new Set(w.view(a).battlefield.map((o) => o.id));
      me.rules.refusal = null;
      me.rules.fix(op!);
      await flush();
      expect(me.rules.refusal).toBeNull();
      const made = w.view(a).battlefield.find((o) => !before.has(o.id));
      expect(made?.rules?.abilities.map((x) => x.usable)).toStrictEqual([true]);
      expect(w.view(a).myActions.some((h) => h.action.t === 'manaAbility' && h.action.obj === made!.id)).toBe(true);
    }
  });

  it('every kind is accepted by a real game, or refused for a game reason', async () => {
    const { w, a, me } = await board();
    const v = w.view(a);
    const land = v.battlefield.find((o) => o.controller === a && o.rules?.types.includes('land'))!;
    const creature = v.battlefield.find((o) => o.controller === a && o.rules?.types.includes('creature'))!;
    const inHand = v.hand[0]!;
    const shown = v.hand[1]!;
    const key = v.command.find((o) => o.owner === a)!.card!;
    const values: Record<FixKind, Record<string, unknown>> = {
      move: { obj: inHand.id, to: 'graveyard' },
      tap: { obj: land.id, tapped: true },
      counters: { on: { obj: creature.id }, kind: '+1/+1', delta: 1 },
      damage: { obj: creature.id, set: 1 },
      choice: { obj: creature.id, color: 'r', types: 'Elf, Goblin', player: 1 - a, word: '', name: '' },
      pt: { obj: creature.id, mode: 'add', power: 2, toughness: 2, until: 'endOfTurn' },
      keyword: { obj: creature.id, kw: 'flying', grant: true, until: 'endOfTurn' },
      control: { obj: creature.id, to: 1 - a, until: 'permanent' },
      haunt: { obj: land.id, on: null },
      encode: { obj: land.id, on: null },
      attach: { obj: land.id, to: null },
      duplicateToken: { obj: creature.id },
      separate: { obj: creature.id, n: 2 },
      transform: { obj: creature.id },
      merge: { obj: land.id, onto: creature.id, over: true },
      split: { obj: creature.id },
      removeFromCombat: { obj: creature.id },
      addAttacker: { obj: creature.id, target: { player: 1 - a } },
      addBlocker: { obj: creature.id, blocking: creature.id },
      removeStackItem: { obj: 'nothing' },
      addStackItem: { source: creature.id, text: 'Each player gains 1 life.' },
      token: { name: 'Spirit', typeLine: 'Token Creature — Spirit', ptText: '1/1', controller: a, n: 1 },
      life: { seat: 1 - a, set: 35 },
      commanderDamage: { seat: 1 - a, card: key, set: 3 },
      commanderCasts: { card: key, set: 1 },
      addMana: { seat: a, mana: 'GG' },
      draw: { seat: a, n: 1 },
      mill: { seat: a, n: 1 },
      shuffle: { seat: a },
      reveal: { objs: [shown.id], to: 'all' },
      look: { seat: a, n: 2 },
      setStep: { step: 'main2', active: null },
      setPriority: { seat: a },
      dayNight: { is: 'night' },
      monarch: { seat: 1 - a },
      mark: { obj: land.id, as: 'solved', on: true },
      initiative: { seat: 1 - a },
      dungeon: { seat: a, name: 'Undercity', room: 2 },
      dungeonDone: { seat: a, name: 'Lost Mine of Phandelver', done: true },
      speed: { seat: a, set: 2 },
      blessing: { seat: a, has: true },
      story: { seat: a, has: true },
      emblem: { seat: a, text: 'Creatures you control get +1/+1.' },
      removeEmblem: { obj: 'nothing' },
      reaskPrompt: {},
      undoVerdict: {},
      endGame: { winners: [a] },
    };
    const outcome: Record<string, string> = {};
    for (const kind of FIX_KINDS) {
      const before = me.client.rules.view!.v;
      me.rules.refusal = null;
      me.rules.fix(buildFixOp(kind, values[kind], a));
      await flush();
      const refusal = me.rules.refusal as { reason: string } | null;
      outcome[kind] = refusal ? 'refused: ' + refusal.reason : me.client.rules.view!.v > before ? 'done' : 'nothing';
    }
    for (const [kind, what] of Object.entries(outcome)) {
      expect(what, kind).not.toMatch(/malformed|not a valid|unknown|undefined|NaN/i);
    }
    expect(outcome.life).toBe('done');
    // The choice made as a permanent entered: set by the form, and on the card for everyone.
    expect(outcome.choice).toBe('done');
    expect(w.view(1 - a).battlefield.find((o) => o.id === creature.id)?.chosen).toStrictEqual({ color: 'R', types: ['Elf', 'Goblin'], player: 1 - a });
    expect(outcome.token).toBe('done');
    expect(outcome.move).toBe('done');
    expect(outcome.reveal).toBe('done');
    expect(outcome.tap).toBe('done');
    expect(outcome.draw).toBe('done');
    // The monarch, the city's blessing and an emblem, given by the forms: on the players for everyone.
    expect([outcome.monarch, outcome.blessing, outcome.emblem]).toStrictEqual(['done', 'done', 'done']);
    expect(outcome.removeEmblem).toBe('refused: That is not an emblem.');
    const seen = w.view(1 - a).players;
    expect(seen[1 - a]?.monarch).toBe(true);
    expect(seen[a]?.blessing).toBe(true);
    expect(seen[a]?.emblems?.map((e) => e.text)).toStrictEqual([['Creatures you control get +1/+1.']]);
  });
});
