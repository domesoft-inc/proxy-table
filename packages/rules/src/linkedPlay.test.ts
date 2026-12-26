// Linked abilities, played (CR 607, 610.3, 400.7): each wording is written on an invented card, read
// by the text compiler and seen in both directions through engine.apply, with the source leaving
// in response and coming back as a new object. The view says which exiled card lies with which
// permanent, and a card exiled face down stays hidden from everyone who may not look.
import { describe, expect, it } from 'vitest';
import { chars, controllerOf } from './characteristics.js';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { describe as logLine } from './log.js';
import type { Prompt } from './prompts.js';
import type { GameState, ObjId, Seat } from './state.js';
import { stackTop } from './state.js';
import { defaultAnswer } from './engine.js';
import { aimAt, both, pick, say, written, playTable, type Chooser, type PlayTable } from './testing/play.js';
import { basic, expectInvariants, type CardSpec } from './testing/scenario.js';
import { compileText } from './text/compile.js';
import { eventsFor, viewFor } from './view.js';

/** A written card every ability of which the engine carries out by itself. */
const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(card.extra.length, name).toBeGreaterThan(0);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name + ': ' + text).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const vanilla = (name: string, pt = '2/2', cost = '{1}{G}') => written(name, 'Creature — Bear', cost, '', { pt });
const doom = read('Test Doom', 'Instant', '{1}{B}', 'Destroy target creature.');
const doom2 = read('Test Ruin', 'Instant', '{1}{B}', 'Destroy target creature.');
const smash = read('Test Smash', 'Instant', '{1}{R}', 'Destroy target artifact.');
const gust = read('Test Gust', 'Instant', '{U}', "Return target creature to its owner's hand.");
const banish = read('Test Banish', 'Instant', '{W}', 'Exile target creature.');
const deck = (tag: string): CardSpec[] => Array.from({ length: 6 }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));

const where = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const controller = (t: PlayTable, name: string): number => controllerOf(t.sc.state, t.sc.lib, t.sc.find(name));
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
const linkedOf = (t: PlayTable, name: string) => t.sc.find(name).linked;
/** What the view says each exiled card lies with, by card name (a spectator's view: it is public). */
const lies = (t: PlayTable, viewer: Seat | null = null): Record<string, string> => {
  const view = viewFor(t.sc.state, t.sc.lib, viewer);
  const out: Record<string, string> = {};
  for (const o of view.exile) if (o.exiledWith !== undefined) out[t.names([o.id])[0] as string] = t.names([o.exiledWith])[0] as string;
  return out;
};

/** Gives a seat priority (a fix), when it does not have it. */
function prio(t: PlayTable, seat: Seat): void {
  if (t.sc.state.turn.priority !== seat) t.d.act(seat, { t: 'fix', op: { op: 'setPriority', seat } });
}

/** More white mana for seat 0: the first payment may have spent it on a generic cost. */
const white = (t: PlayTable): void => { t.d.act(0, { t: 'fix', op: { op: 'addMana', seat: 0, mana: ['W', 'W', 'W'] } }); };

/** Casts a permanent and stops with its enters ability on the stack, targets chosen, before anyone has passed on it. */
function castUntilTrigger(t: PlayTable, seat: Seat, name: string, choose: Chooser = () => undefined): ObjId {
  t.put(seat, name, choose);
  for (let i = 0; i < 60; i++) {
    const s = t.sc.state;
    const top = stackTop(s);
    if (!s.pending && top && top.stack?.kind === 'triggered' && top.stack.complete) return top.id;
    if (s.pending) {
      const who = s.pending.prompts[0]?.seat as Seat;
      const fallback = defaultAnswer(s, t.sc.lib, who);
      if (!fallback || fallback.t !== 'answer') throw new Error('no default');
      const prompt = s.pending.prompts.find((p) => p.id === fallback.prompt) as Prompt;
      t.d.act(who, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? fallback.answer });
    } else t.d.pass(s.turn.priority as Seat);
  }
  throw new Error('no trigger of ' + name + ' reached the stack');
}

/** With something of seat 0 on the stack: seat 0 passes, and seat 1 answers with this spell at these targets; then everything resolves. */
function respond(t: PlayTable, spell: string, target: string, choose: Chooser = () => undefined): GameEvent[] {
  t.d.pass(0);
  t.put(1, spell, aimAt([target]));
  return t.settle(choose);
}

describe('exile until ~ leaves the battlefield (CR 610.3)', () => {
  const jailer = read('Test Jailer', 'Creature — Human', '{2}{W}', 'When Test Jailer enters, exile target creature an opponent controls until Test Jailer leaves the battlefield.', '2/2');

  it('is read as an exile with a duration, and "for as long as ~ remains on the battlefield" as the same', () => {
    expect(jailer.extra[0]).toMatchObject({ kind: 'triggered', effect: { steps: [{ op: 'exile', until: 'sourceLeaves' }] } });
    const [a] = compileText('When ~ enters, exile target creature for as long as ~ remains on the battlefield.');
    expect(a).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'exile', until: 'sourceLeaves' }] } });
  });

  it('exiles, the view says with what, and the card comes back at once under its owner\'s control when the source leaves', () => {
    const t = playTable({ hands: [[jailer], [doom]], battlefield: [[], [vanilla('Test Bear')]], libraries: [deck('A'), deck('B')] });
    const bearWas = t.sc.id('Test Bear');
    t.cast(0, 'Test Jailer', aimAt(['Test Bear']));
    expect(where(t, 'Test Bear')).toBe('exile');
    expect(lies(t)).toStrictEqual({ 'Test Bear': 'Test Jailer' });
    expect(lies(t, 1)).toStrictEqual({ 'Test Bear': 'Test Jailer' });
    expect(linkedOf(t, 'Test Jailer')?.held).toStrictEqual([{ id: t.sc.id('Test Bear'), to: 'battlefield' }]);
    expectInvariants(t.sc.state, t.sc.lib);
    // The opponent destroys the source: the bear is back before anyone gets priority again (no trigger, nothing to respond to).
    prio(t, 1);
    const events = t.cast(1, 'Test Doom', aimAt(['Test Jailer']));
    expect([where(t, 'Test Jailer'), where(t, 'Test Bear'), controller(t, 'Test Bear')]).toStrictEqual(['graveyard', 'battlefield', 1]);
    // A new object (CR 400.7), untapped.
    expect(t.sc.id('Test Bear')).not.toBe(bearWas);
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    expect(events.filter((e) => e.e.k === 'trigger')).toStrictEqual([]);
    expect(lies(t)).toStrictEqual({});
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('exiles nothing when the source has left before the ability resolves', () => {
    const t = playTable({ hands: [[jailer], [doom]], battlefield: [[], [vanilla('Test Bear')]], libraries: [deck('A'), deck('B')] });
    castUntilTrigger(t, 0, 'Test Jailer', aimAt(['Test Bear']));
    const events = respond(t, 'Test Doom', 'Test Jailer');
    expect([where(t, 'Test Jailer'), where(t, 'Test Bear')]).toStrictEqual(['graveyard', 'battlefield']);
    expect(events.some((e) => e.e.k === 'note' && e.e.text.includes('nothing is exiled'))).toBe(true);
    expect(t.sc.state.zones.exile).toStrictEqual([]);
  });

  it('a source that left and came back is a new object: it holds only what it exiled since (CR 400.7)', () => {
    const t = playTable({ hands: [[jailer], [gust, doom]], battlefield: [[], [vanilla('Test Bear'), vanilla('Test Wolf')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Jailer', aimAt(['Test Bear']));
    prio(t, 1);
    t.cast(1, 'Test Gust', aimAt(['Test Jailer']));
    expect([where(t, 'Test Jailer'), where(t, 'Test Bear')]).toStrictEqual(['hand', 'battlefield']);
    prio(t, 0);
    white(t);
    t.cast(0, 'Test Jailer', aimAt(['Test Wolf']));
    expect([where(t, 'Test Wolf'), where(t, 'Test Bear')]).toStrictEqual(['exile', 'battlefield']);
    expect(linkedOf(t, 'Test Jailer')?.held?.map((h) => h.id)).toStrictEqual([t.sc.id('Test Wolf')]);
    expect(lies(t)).toStrictEqual({ 'Test Wolf': 'Test Jailer' });
    prio(t, 1);
    t.cast(1, 'Test Doom', aimAt(['Test Jailer']));
    expect([where(t, 'Test Wolf'), where(t, 'Test Bear')]).toStrictEqual(['battlefield', 'battlefield']);
  });

  it('a card that left exile meanwhile is another object and stays where it went (CR 400.7)', () => {
    const t = playTable({ hands: [[jailer], [doom]], battlefield: [[], [vanilla('Test Bear')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Jailer', aimAt(['Test Bear']));
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Bear'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    expect(lies(t)).toStrictEqual({});
    prio(t, 1);
    t.cast(1, 'Test Doom', aimAt(['Test Jailer']));
    expect(where(t, 'Test Bear')).toBe('graveyard');
  });

  it('several cards come back together, and "exiled this way" counts them', () => {
    const warden = read('Test Warden', 'Creature — Giant', '{4}{W}', 'When Test Warden enters, exile all other creatures until Test Warden leaves the battlefield. Put a +1/+1 counter on Test Warden for each creature exiled this way.', '3/3');
    const t = playTable({ hands: [[warden], [doom]], battlefield: [[vanilla('Test Cub')], [vanilla('Test Bear'), vanilla('Test Wolf')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Warden');
    expect(['Test Cub', 'Test Bear', 'Test Wolf'].map((n) => where(t, n))).toStrictEqual(['exile', 'exile', 'exile']);
    expect(t.sc.find('Test Warden').counters['+1/+1']).toBe(3);
    prio(t, 1);
    const events = t.cast(1, 'Test Doom', aimAt(['Test Warden']));
    expect(['Test Cub', 'Test Bear', 'Test Wolf'].map((n) => [where(t, n), controller(t, n)])).toStrictEqual([['battlefield', 0], ['battlefield', 1], ['battlefield', 1]]);
    // One event for all of them (CR 610.3): the returns share a batch.
    const back = events.filter((e) => e.e.k === 'zone' && e.e.from === 'exile' && e.e.to === 'battlefield');
    expect(new Set(back.map((e) => (e.e.k === 'zone' ? e.e.batch : -1))).size).toBe(1);
    expect(back.length).toBe(3);
  });

  it('a source that exiles itself ends the duration as it begins: it comes straight back, a new object (CR 610.3, 400.7)', () => {
    const keeper = read('Test Keeper', 'Creature — Human', '{2}{W}', 'When Test Keeper enters, exile target creature until Test Keeper leaves the battlefield.', '2/2');
    const t = playTable({ hands: [[keeper], []], battlefield: [[], [vanilla('Test Bear')]], libraries: [deck('A'), deck('B')] });
    let aimed = 0;
    const first = t.cast(0, 'Test Keeper', (p, tt) => (p.body.k === 'targets' ? aimAt([aimed++ === 0 ? 'Test Keeper' : 'Test Bear'])(p, tt) : undefined));
    // It entered twice: once cast, once back from exile; the second time its ability exiled the bear.
    expect(first.filter((e) => e.e.k === 'trigger').length).toBe(2);
    expect([where(t, 'Test Keeper'), where(t, 'Test Bear'), lies(t)]).toStrictEqual(['battlefield', 'exile', { 'Test Bear': 'Test Keeper' }]);
  });

  it('a mass exile that could take the source with it, and the same words on an instant, stay by hand', () => {
    const [mass] = compileText('When ~ enters, exile all creatures until ~ leaves the battlefield.');
    expect([mass?.conf, mass && isAutomatic(mass)]).toStrictEqual(['none', false]);
    const [spell] = compileText('Exile target creature until ~ leaves the battlefield.', { isSpell: true });
    expect([spell?.conf, spell && isAutomatic(spell)]).toStrictEqual(['none', false]);
  });
});

describe('"the exiled card" of another ability of the same permanent (CR 607.2a)', () => {
  const bailiff = read('Test Bailiff', 'Creature — Human', '{2}{W}',
    "When Test Bailiff enters, exile target creature.\nWhen Test Bailiff leaves the battlefield, return the exiled creature to the battlefield under its owner's control.", '2/2');

  it('the leaves ability returns what the enters ability exiled', () => {
    const t = playTable({ hands: [[bailiff], [doom]], battlefield: [[], [vanilla('Test Bear')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Bailiff', aimAt(['Test Bear']));
    expect([where(t, 'Test Bear'), lies(t)]).toStrictEqual(['exile', { 'Test Bear': 'Test Bailiff' }]);
    // No duration here: nothing is held, the second ability does the returning.
    expect(linkedOf(t, 'Test Bailiff')).toStrictEqual({ exiled: [t.sc.id('Test Bear')] });
    prio(t, 1);
    const events = t.cast(1, 'Test Doom', aimAt(['Test Bailiff']));
    expect(events.filter((e) => e.e.k === 'trigger').length).toBe(1);
    expect([where(t, 'Test Bear'), controller(t, 'Test Bear')]).toStrictEqual(['battlefield', 1]);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('with the source gone in response, the leaves ability finds nothing and the exile then lasts (CR 607.2a)', () => {
    const t = playTable({ hands: [[bailiff], [doom]], battlefield: [[], [vanilla('Test Bear')]], libraries: [deck('A'), deck('B')] });
    castUntilTrigger(t, 0, 'Test Bailiff', aimAt(['Test Bear']));
    respond(t, 'Test Doom', 'Test Bailiff');
    expect([where(t, 'Test Bailiff'), where(t, 'Test Bear')]).toStrictEqual(['graveyard', 'exile']);
    expect(lies(t)).toStrictEqual({});
  });

  it('a card exiled by something else is not "the exiled card"', () => {
    const t = playTable({ hands: [[bailiff, banish], [doom]], battlefield: [[], [vanilla('Test Bear'), vanilla('Test Wolf')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Bailiff', aimAt(['Test Bear']));
    white(t);
    t.cast(0, 'Test Banish', aimAt(['Test Wolf']));
    expect(lies(t)).toStrictEqual({ 'Test Bear': 'Test Bailiff' });
    prio(t, 1);
    t.cast(1, 'Test Doom', aimAt(['Test Bailiff']));
    expect([where(t, 'Test Bear'), where(t, 'Test Wolf')]).toStrictEqual(['battlefield', 'exile']);
  });

  it('the words on a card that exiles nothing are left to the players', () => {
    const [a] = compileText("When ~ leaves the battlefield, return the exiled card to the battlefield under its owner's control.");
    expect([a?.kind, a?.why]).toStrictEqual(['unread', 'speaks of cards this card exiled, and nothing read on it exiles']);
  });

  it('"the exiled card" after an exile in the same effect is that effect\'s own', () => {
    const [a] = compileText("{1}: Exile target creature you control. Return the exiled card to the battlefield under its owner's control.");
    expect(a).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'exile' }, { op: 'move', what: { t: 'result', of: 'exiled' } }] } });
  });
});

describe('"for each creature card exiled with it" (CR 607.2a)', () => {
  const hoarder = read('Test Hoarder', 'Creature — Zombie', '{2}{B}', 'When Test Hoarder enters, exile target card from a graveyard.\nTest Hoarder gets +1/+1 for each creature card exiled with it.', '3/2');

  it('counts the creature cards it exiled, and no others', () => {
    const t = playTable({ hands: [[hoarder, banish], [gust]], battlefield: [[], [vanilla('Test Wolf')]], graveyards: [[vanilla('Test Bear')], [basic('Forest', 'Test Grove')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Hoarder', aimAt(['Test Bear']));
    expect([where(t, 'Test Bear'), power(t, 'Test Hoarder'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Hoarder')).toughness]).toStrictEqual(['exile', 4, 3]);
    expect(lies(t)).toStrictEqual({ 'Test Bear': 'Test Hoarder' });
    // A creature exiled by another card does not count.
    t.cast(0, 'Test Banish', aimAt(['Test Wolf']));
    expect(power(t, 'Test Hoarder')).toBe(4);
    // Back to hand and cast again: a new object with no links (CR 400.7); a land card is no creature card.
    prio(t, 1);
    t.cast(1, 'Test Gust', aimAt(['Test Hoarder']));
    prio(t, 0);
    t.cast(0, 'Test Hoarder', aimAt(['Test Grove']));
    expect([where(t, 'Test Grove'), where(t, 'Test Bear'), power(t, 'Test Hoarder')]).toStrictEqual(['exile', 'exile', 3]);
    expect(lies(t)).toStrictEqual({ 'Test Grove': 'Test Hoarder' });
  });
});

describe('a replacement effect that exiles, and a card put back from among the cards exiled with ~ (CR 607.2a)', () => {
  const crypt = read('Test Crypt', 'Land', '',
    '{T}: Add {C}.\nIf a creature you control would die, exile it instead.\n{X}, {T}, Sacrifice Test Crypt: Put a creature card with mana value X or less exiled with Test Crypt onto the battlefield.');
  const setUp = (): PlayTable => {
    const t = playTable({ hands: [[banish], [doom, doom2]], battlefield: [[crypt, vanilla('Test Bear'), vanilla('Test Ox', '4/4', '{3}{G}{G}'), vanilla('Test Cub')], [vanilla('Test Wolf')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Banish', aimAt(['Test Cub']));
    prio(t, 1);
    t.cast(1, 'Test Doom', aimAt(['Test Bear']));
    prio(t, 1);
    t.cast(1, 'Test Ruin', aimAt(['Test Ox']));
    return t;
  };
  const xIs = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

  it('the creatures it exiled instead of dying lie with it; one exiled by a spell does not', () => {
    const t = setUp();
    expect(['Test Bear', 'Test Ox', 'Test Cub'].map((n) => where(t, n))).toStrictEqual(['exile', 'exile', 'exile']);
    expect(lies(t)).toStrictEqual({ 'Test Bear': 'Test Crypt', 'Test Ox': 'Test Crypt' });
  });

  it('with the source sacrificed as the cost, a card that fits X is put onto the battlefield under your control', () => {
    const t = setUp();
    prio(t, 0);
    t.activate(0, 'Test Crypt', 2, xIs(2));
    // Only the bear fits (the ox costs five, the cub was exiled by a spell): there is nothing to choose.
    expect([where(t, 'Test Crypt'), where(t, 'Test Bear'), controller(t, 'Test Bear'), where(t, 'Test Ox'), where(t, 'Test Cub')]).toStrictEqual(['graveyard', 'battlefield', 0, 'exile', 'exile']);
  });

  it('with X large enough for two of them the player chooses one', () => {
    const t = setUp();
    prio(t, 0);
    t.d.act(0, { t: 'fix', op: { op: 'addMana', seat: 0, mana: ['G', 'G', 'G', 'G', 'G'] } });
    t.activate(0, 'Test Crypt', 2, both(xIs(5), pick('Test Ox')));
    expect([where(t, 'Test Bear'), where(t, 'Test Ox'), controller(t, 'Test Ox'), where(t, 'Test Cub')]).toStrictEqual(['exile', 'battlefield', 0, 'exile']);
  });

  it('with X too small for any of them nothing moves', () => {
    const t = setUp();
    prio(t, 0);
    t.activate(0, 'Test Crypt', 2, xIs(1));
    expect([where(t, 'Test Crypt'), where(t, 'Test Bear'), where(t, 'Test Ox'), where(t, 'Test Cub')]).toStrictEqual(['graveyard', 'exile', 'exile', 'exile']);
  });
});

describe('"the chosen creature" (CR 607.2d)', () => {
  const contract = read('Test Contract', 'Artifact', '{2}',
    'When Test Contract enters, draw a card, then choose a creature an opponent controls.\nWhen the chosen creature dies, you may sacrifice Test Contract. If you do, draw a card.');
  const start = (): PlayTable => {
    const t = playTable({ hands: [[contract, doom, doom2], [gust, smash]], battlefield: [[], [vanilla('Test Bear'), vanilla('Test Wolf')]], libraries: [deck('A'), deck('B')] });
    t.cast(0, 'Test Contract', pick('Test Bear'));
    return t;
  };

  it('the choice is remembered on the permanent, and its death triggers the other ability', () => {
    const t = start();
    expect(linkedOf(t, 'Test Contract')).toStrictEqual({ chosen: [t.sc.id('Test Bear')] });
    const before = t.hand(0).length;
    const events = t.cast(0, 'Test Doom', both(aimAt(['Test Bear']), say(true)));
    expect(events.filter((e) => e.e.k === 'trigger').length).toBe(1);
    // Doom left the hand, the trigger drew one.
    expect([where(t, 'Test Contract'), t.hand(0).length]).toStrictEqual(['graveyard', before]);
  });

  it('another creature dying does nothing', () => {
    const t = start();
    const events = t.cast(0, 'Test Doom', both(aimAt(['Test Wolf']), say(true)));
    expect(events.filter((e) => e.e.k === 'trigger')).toStrictEqual([]);
    expect(where(t, 'Test Contract')).toBe('battlefield');
  });

  it('the chosen creature that left and came back is a new object, no longer the chosen one (CR 400.7)', () => {
    const t = start();
    prio(t, 1);
    t.cast(1, 'Test Gust', aimAt(['Test Bear']));
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Bear'), to: 'battlefield', pos: 'top', controller: null, tapped: false } });
    prio(t, 0);
    const events = t.cast(0, 'Test Doom', both(aimAt(['Test Bear']), say(true)));
    expect(events.filter((e) => e.e.k === 'trigger')).toStrictEqual([]);
    expect([where(t, 'Test Bear'), where(t, 'Test Contract')]).toStrictEqual(['graveyard', 'battlefield']);
  });

  it('with the source gone before its enters ability resolves, nothing is remembered and nothing triggers later', () => {
    const t = playTable({ hands: [[contract, doom], [smash]], battlefield: [[], [vanilla('Test Bear')]], libraries: [deck('A'), deck('B')] });
    castUntilTrigger(t, 0, 'Test Contract');
    respond(t, 'Test Smash', 'Test Contract', pick('Test Bear'));
    expect(where(t, 'Test Contract')).toBe('graveyard');
    expect(t.sc.state.leftLinks ?? {}).toStrictEqual({});
    prio(t, 0);
    const events = t.cast(0, 'Test Doom', both(aimAt(['Test Bear']), say(true)));
    expect(events.filter((e) => e.e.k === 'trigger')).toStrictEqual([]);
  });

  it('the trigger alone, on a card that chooses nothing, is left to the players', () => {
    const [a] = compileText('When the chosen creature dies, draw a card.');
    expect(a?.kind).toBe('unread');
  });
});

describe('a linked card exiled face down (CR 406.3, 607.2a)', () => {
  const vault = read('Test Vault', 'Artifact', '{2}', "When Test Vault enters, exile a card from your hand face down.\nWhen Test Vault leaves the battlefield, return the exiled card to its owner's hand.");
  type Viewer = Seat | null;
  const VIEWERS: Viewer[] = [0, 1, 2, null];
  interface Frame { state: GameState; events: GameEvent[] }

  /** Plays the vault at a table of three and returns every state and its events on the way. */
  function play(): { t: PlayTable; frames: Frame[] } {
    const t = playTable({ players: 3, hands: [[vault, vanilla('Hid Gem')], [smash], []], libraries: [deck('A'), deck('B'), deck('C')] });
    const frames: Frame[] = [];
    const act = t.d.act;
    t.d.act = (seat, action) => {
      const r = act(seat, action);
      frames.push({ state: r.state, events: r.events });
      return r;
    };
    t.cast(0, 'Test Vault', pick('Hid Gem'));
    return { t, frames };
  }

  /** Every place a viewer who is not allowed reads the card's name. */
  function leaks(t: PlayTable, frames: readonly Frame[], allowed: readonly Seat[]): string[] {
    const out = new Set<string>();
    for (const [n, f] of frames.entries()) {
      for (const v of VIEWERS) {
        if (v !== null && allowed.includes(v)) continue;
        const texts: [string, string][] = [
          ['view', JSON.stringify(viewFor(f.state, t.sc.lib, v))],
          ['events', JSON.stringify(eventsFor(f.state, t.sc.lib, v, f.events))],
          ['log', f.events.map((ev) => logLine(f.state, t.sc.lib, ev, ['P0', 'P1', 'P2']) ?? '').join('\n')],
        ];
        for (const [place, text] of texts) if (text.includes('Hid Gem')) out.add((v === null ? 'the spectator' : 'seat ' + v) + ' reads it in the ' + place + ' (action ' + n + ')');
      }
    }
    return [...out];
  }

  it('only its owner ever learns which card it is; everyone sees that a card lies with the vault', () => {
    const { t, frames } = play();
    const gem = t.sc.find('Hid Gem');
    expect([gem.zone, gem.status.faceDown]).toStrictEqual(['exile', true]);
    for (const v of VIEWERS) {
      const seen = viewFor(t.sc.state, t.sc.lib, v).exile.find((o) => o.id === gem.id);
      expect([v, seen?.exiledWith, seen?.faceDown, seen?.def?.name ?? null, seen?.rules === null]).toStrictEqual([v, t.sc.id('Test Vault'), true, v === 0 ? 'Hid Gem' : null, v !== 0]);
    }
    // The vault is destroyed: the card goes back to its owner's hand, still unseen by the others.
    prio(t, 1);
    t.cast(1, 'Test Smash', aimAt(['Test Vault']));
    expect(where(t, 'Hid Gem')).toBe('hand');
    expect(leaks(t, frames, [0])).toStrictEqual([]);
  });

  it('the scan does see it: told that not even the owner may know, it reports the owner', () => {
    const { t, frames } = play();
    const found = leaks(t, frames, []);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((line) => line.startsWith('seat 0 '))).toBe(true);
  });

  it('the same card exiled face up would be read by everyone: the scan fails without "face down"', () => {
    const open = read('Test Vault', 'Artifact', '{2}', "When Test Vault enters, exile a card from your hand.\nWhen Test Vault leaves the battlefield, return the exiled card to its owner's hand.");
    const t = playTable({ players: 3, hands: [[open, vanilla('Hid Gem')], [], []], libraries: [deck('A'), deck('B'), deck('C')] });
    const frames: Frame[] = [];
    const act = t.d.act;
    t.d.act = (seat, action) => {
      const r = act(seat, action);
      frames.push({ state: r.state, events: r.events });
      return r;
    };
    t.cast(0, 'Test Vault', pick('Hid Gem'));
    expect(lies(t)).toStrictEqual({ 'Hid Gem': 'Test Vault' });
    expect(leaks(t, frames, [0]).length).toBeGreaterThan(0);
  });
});
