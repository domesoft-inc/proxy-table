import { describe, expect, it } from 'vitest';
import { written, playTable, readings } from './testing/play.js';
import { chars } from './characteristics.js';
import { defaultAnswer } from './engine.js';
import { mostForced } from './combat.js';
import { waterbendReduce } from './convoke.js';

const page = written('Page', 'Sorcery', '{G}', 'You gain 1 life.');
const yes = (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);

describe('review findings', () => {
  it('asks each player how many to draw (CR 121.1)', () => {
    const call = written('Call', 'Sorcery', '{U}', 'Each player draws up to two cards.');
    const t = playTable({ hands: [[call], []], libraries: [[page, page], [page, page]] });
    t.cast(0, 'Call', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: p.seat === 0 ? 0 : 2 } : undefined));
    expect(t.sc.state.players.map((_p, i) => t.sc.state.zones.hand[i]!.length)).toEqual([0, 2]);
  });

  it('counts a paid multikicker as kicked (CR 702.33c)', () => {
    const drum = written('Drum', 'Sorcery', '{G}', 'Multikicker {1}\nYou gain 1 life. If this spell was kicked, you gain 5 life.');
    const forests = [0, 1].map((i) => written('Wood ' + i, 'Basic Land — Forest', '', ''));
    const t = playTable({ hands: [[drum], []], battlefield: [forests, []] });
    t.cast(0, 'Drum', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : yes(p)));
    expect(t.sc.state.players[0]!.life).toBe(46);
  });

  it('sacrifices the greatest mana value, not the greatest power (CR 202.3)', () => {
    const edict = written('Edict', 'Sorcery', '{B}', 'Each opponent sacrifices a creature with the greatest mana value among creatures and planeswalkers they control.');
    const big = written('Big', 'Creature — Ox', '{5}', '', { pt: '2/2' });
    const small = written('Small', 'Creature — Ox', '{1}', '', { pt: '5/5' });
    const t = playTable({ hands: [[edict], []], battlefield: [[], [big, small]] });
    t.cast(0, 'Edict');
    expect([t.sc.find('Big').zone, t.sc.find('Small').zone]).toEqual(['graveyard', 'battlefield']);
  });

  it('does not read +X/+X as a number', () => {
    const tilt = written('Tilt', 'Instant', '{W}', 'Exile target Equipment, or creatures you control get +X/+X until end of turn.');
    expect(JSON.stringify(tilt.extra)).not.toContain('null');
  });

  it('gives a second target inside "creatures target player controls" its own number (CR 115.1)', () => {
    const both = written('Both', 'Sorcery', '{W}', 'Tap creatures target player controls. Untap target creature.');
    expect(readings(both)).toEqual(['understood']);
    expect(JSON.stringify(both.extra)).toContain('"i":1');
  });

  it('asks once for a spell that is copied and then returned', () => {
    const turn = written('Back Turn', 'Instant', '{U}', "Copy target instant or sorcery spell, then return it to its owner's hand. You may choose new targets for the copy.");
    expect(JSON.stringify(turn.extra)).not.toContain('"i":1');
  });

  it('keeps untargeted damage off a protected player (CR 702.16e)', () => {
    const ward = written('Ward', 'Enchantment', '{W}', 'You and creatures you control have protection from artifacts.');
    const fan = written('Fan', 'Artifact', '{1}', '{T}: Fan deals 1 damage to each opponent.');
    const t = playTable({ battlefield: [[fan], [ward]] });
    t.activate(0, 'Fan', 0);
    expect(t.sc.state.players[1]!.life).toBe(40);
  });

  it('counts a static ability behind the second door (CR 709.5)', () => {
    const house = written('Porch // Loft', 'Enchantment — Room', '{W} // {1}{W}', 'You gain 1 life whenever a creature you control dies.\n\n---\n\nCreatures you control get +1/+1.', { layout: 'split' });
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ battlefield: [[house, cub], []] });
    t.sc.state.objects[t.sc.state.zones.battlefield[0]!]!.unlocked = [1];
    t.sc.state.nextTimestamp++;
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Cub')).power).toBe(3);
  });
});

describe('as many attack requirements as the limits allow (CR 508.1d)', () => {
  it('moves one already placed to make room for another', () => {
    const rb = { mods: [1, 2].map((n) => ({ rule: { k: 'attackLimit', n: 1 }, src: { id: 'w' + n } })) };
    const options = [{ id: 'a', targets: [{ obj: 'w1' }, { obj: 'w2' }] }, { id: 'b', targets: [{ obj: 'w1' }] }];
    expect(mostForced(rb as never, options as never, ['a', 'b'])).toEqual([{ id: 'a', target: { obj: 'w2' } }, { id: 'b', target: { obj: 'w1' } }]);
    // A swarm counts as many as it stands for (swarm.ts).
    expect(mostForced(rb as never, options as never, ['a', 'b'], () => 1, (id) => (id === 'b' ? 80 : 1)).map((x) => x.id)).toEqual(['a']);
  });
});

describe('a source that leaves (CR 608.2h)', () => {
  it('is remembered as it was when it left, not when its ability was activated', () => {
    const poker = written('Poker', 'Creature — Goblin', '{R}', '{T}: Poker deals damage equal to its power to any target.', { pt: '1/1' });
    const swell = written('Swell', 'Instant', '{G}', 'Target creature gets +3/+3 until end of turn.');
    const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
    const t = playTable({ hands: [[swell, zap], []], battlefield: [[poker], []] });
    const id = t.sc.id('Poker');
    const at = (who: unknown) => (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[who as never]] } : undefined);
    t.d.act(0, { t: 'activate', obj: id, ability: 0 });
    const asked = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: asked.id, answer: { k: 'targets', chosen: [[{ player: 1 }]] } });
    t.put(0, 'Swell', at({ obj: id }));
    t.d.pass(0);
    t.d.pass(1);
    t.cast(0, 'Zaplet', at({ obj: id }));
    expect(t.sc.state.players[1]!.life).toBe(36);
  });
});

describe('winning instead of an empty draw (CR 614.1a, 104.2b)', () => {
  it('wins at once, before the rest of the spell', () => {
    const sage = written('Last Sage', 'Creature — Wizard', '{U}', 'If you would draw a card while your library has no cards in it, you win the game instead.', { pt: '1/1' });
    const gulp = written('Gulp', 'Sorcery', '{U}', 'Draw a card. You lose 50 life.');
    const t = playTable({ hands: [[gulp], []], battlefield: [[sage], []] });
    t.cast(0, 'Gulp');
    expect(t.sc.state.result?.winners).toEqual([0]);
  });
});

describe('a protection color of your choice (CR 702.16a)', () => {
  it('offers each color by name', () => {
    const bless = written('Bless', 'Instant', '{W}', 'Target creature you control gains protection from the color of your choice until end of turn.');
    const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[bless], []], battlefield: [[ox], []] });
    let options: readonly string[] = [];
    t.cast(0, 'Bless', (p) => {
      if (p.body.k === 'targets') return { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] };
      if (p.body.k !== 'chooseType') return undefined;
      options = p.body.options;
      return { k: 'chooseType', type: 'protection from red' };
    });
    expect(options).toHaveLength(5);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Ox')).abilities.map((a) => a.ir)).toContainEqual(expect.objectContaining({ kw: 'protection', filter: { colors: ['R'] } }));
  });
});

describe('a waterbend discount over two generic symbols (CR 601.2f)', () => {
  it('takes from all of them', () => {
    const { cost, used } = waterbendReduce({ mana: [{ kind: 'generic', n: 1 }, { kind: 'generic', n: 3 }], waterbend: [{ kind: 'generic', n: 3 }], parts: [] }, 3, 0);
    expect([used, cost.mana]).toEqual([3, [{ kind: 'generic', n: 1 }]]);
  });
});

describe('a source that changes color and then leaves (CR 608.2h, 702.16e)', () => {
  it('is judged by protection as it last was', () => {
    const poker = written('Poker', 'Creature — Goblin', '{R}', '{T}: Poker deals 1 damage to target creature.', { pt: '1/1' });
    const moss = written('Moss', 'Creature — Ox', '{G}', 'Protection from green', { pt: '2/2' });
    const paint = written('Paint', 'Instant', '{G}', 'Target creature becomes green until end of turn.');
    const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
    expect(readings(paint)).toEqual(['understood']);
    const t = playTable({ hands: [[paint, zap], []], battlefield: [[poker], [moss]] });
    const id = t.sc.id('Poker');
    const at = (who: unknown) => (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[who as never]] } : undefined);
    t.d.act(0, { t: 'activate', obj: id, ability: 0 });
    const asked = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: asked.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Moss') }]] } });
    t.put(0, 'Paint', at({ obj: id }));
    t.d.pass(0);
    t.d.pass(1);
    t.cast(0, 'Zaplet', at({ obj: id }));
    expect(t.sc.find('Moss').damage).toBe(0);
  });
});

describe('a source that changes type and then leaves (CR 608.2h, 702.16b)', () => {
  it('cannot go on targeting a player protected from what it last was', () => {
    const keep = written('Sour Keep', 'Land', '', "{T}: Target player loses 1 life.\n{1}: Until end of turn, this land becomes a 3/3 creature. It's still a land.");
    const envoy = written('Envoy', 'Creature — Angel', '{W}', 'As this creature enters, choose a card type.\nYou and creatures you control have protection from the chosen card type.', { pt: '7/7' });
    const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
    const t = playTable({ hands: [[zap], [envoy]], battlefield: [[keep], []] });
    t.sc.state.turn.active = 1;
    t.sc.state.turn.priority = 1;
    t.cast(1, 'Envoy', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [p.body.texts.findIndex((x) => x.startsWith('Creature'))] } : p.body.k === 'chooseType' ? { k: 'chooseType', type: p.body.options.find((o) => o.toLowerCase() === 'creature') ?? '' } : undefined));
    t.sc.state.turn.priority = 0;
    const id = t.sc.id('Sour Keep');
    t.d.act(0, { t: 'activate', obj: id, ability: 0 });
    const asked = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: asked.id, answer: { k: 'targets', chosen: [[{ player: 1 }]] } });
    t.d.act(0, { t: 'activate', obj: id, ability: 1 });
    while (t.sc.state.casting) { const next = defaultAnswer(t.sc.state, t.sc.lib, 0)!; t.d.act(0, next); }
    t.d.pass(0);
    t.d.pass(1);
    t.d.pass(1);
    t.cast(0, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    expect(t.sc.find('Sour Keep').zone).toBe('graveyard');
    expect(t.life(1)).toBe(40);
  });
});
