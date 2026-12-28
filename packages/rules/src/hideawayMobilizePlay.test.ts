// Mobilize (CR 702.181) and hideaway (CR 702.75), from invented card text to the end of the turn.
import { describe, expect, it } from 'vitest';
import { eventsFor, viewFor } from './view.js';
import { chars } from './characteristics.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { fight, playTable, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const card = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const c = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(readings(c), text).toStrictEqual(readings(c).map(() => 'understood'));
  return c;
};
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const filler = Array.from({ length: 10 }, (_, i): CardSpec => ({ ...bear, card: { ...bear.card, name: 'Filler ' + i } }));
const on = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
const warriors = (t: PlayTable) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.subtypes.includes('Warrior'));
/** Plays on until the active player has changed. */
const turnOver = (t: PlayTable): void => { const n = t.sc.state.turn.number; t.d.run((s) => s.turn.number > n, 400); };

describe('mobilize (CR 702.181)', () => {
  const chief = card('Test Chief', 'Creature — Orc', '{2}{R}', 'Mobilize 2', '3/3');

  it('makes that many red 1/1 Warriors, tapped and attacking, that deal damage and are sacrificed at the end step', () => {
    const t = playTable({ battlefield: [[chief], []], libraries: [filler, filler] });
    const before = t.life(1);
    fight(t, [['Test Chief', 1]]);
    expect(warriors(t).map((d) => [d.power, d.toughness, d.colors])).toStrictEqual([[1, 1, ['R']], [1, 1, ['R']]]);
    expect(warriors(t).every((d) => t.sc.state.objects[d.id]?.status.tapped)).toBe(true);
    expect(before - t.life(1)).toBe(5);
    turnOver(t);
    expect(on(t)).toStrictEqual(['Test Chief']);
  });

  it('an effect can grant it, and two instances each make their own', () => {
    const horn = card('Test Horn', 'Enchantment', '{R}', 'Creatures you control have mobilize 1.');
    const t = playTable({ battlefield: [[chief, bear, horn], []], libraries: [filler, filler] });
    fight(t, [['Test Chief', 1], ['Test Bear', 1]]);
    expect(warriors(t)).toHaveLength(4);
  });

  it('"mobilize X, where X is its power": counted as the trigger resolves', () => {
    const lord = card('Test Warlord', 'Creature — Orc', '{2}{R}', "Mobilize X, where X is Test Warlord's power.", '3/3');
    const t = playTable({ battlefield: [[lord], []], libraries: [filler, filler] });
    fight(t, [['Test Warlord', 1]]);
    expect(warriors(t)).toHaveLength(3);
    turnOver(t);
    expect(on(t)).toStrictEqual(['Test Warlord']);
  });
});

it('mobilize X with no power makes nothing, and the attacker is not sacrificed for it', () => {
  const meek = card('Test Meek', 'Creature — Orc', '{R}', "Mobilize X, where X is Test Meek's power.", '0/3');
  const t = playTable({ battlefield: [[meek], []], libraries: [filler, filler] });
  fight(t, [['Test Meek', 1]]);
  turnOver(t);
  expect(on(t)).toStrictEqual(['Test Meek']);
});

describe('hideaway (CR 702.75)', () => {
  const ogre = card('Test Ogre', 'Creature — Ogre', '{6}{R}', '', '5/5');
  const cave = card('Test Cave', 'Artifact', '{1}', 'Hideaway 4\n{T}: You may play the exiled card without paying its mana cost.');
  /** Puts the card on top of the library, whichever end that is, then plays the hideaway permanent and hides that card. */
  const hidden = (what: CardSpec, by: CardSpec = cave): PlayTable => {
    const t = playTable({ hands: [[by], []], libraries: [[what, ...filler], filler] });
    const lib = t.sc.state.zones.library[0] as string[];
    lib.push(...lib.splice(lib.indexOf(t.sc.id(what.card.name)), 1));
    t.cast(0, by.card.name, (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [x.sc.id(what.card.name)] } : undefined));
    return t;
  };

  it('one of the top four goes to exile face down, the rest go to the bottom', () => {
    const t = hidden(ogre);
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect([asked?.private, asked?.body.k === 'chooseObjects' && asked.body.from.length]).toStrictEqual([true, 4]);
    const o = t.sc.find('Test Ogre');
    expect([o.zone, o.status.faceDown, t.sc.state.zones.library[0]?.length]).toStrictEqual(['exile', true, 10]);
  });

  it('only its controller knows the card, in the view and in the events', () => {
    const t = hidden(ogre);
    const text = (seat: number | null): string => JSON.stringify([viewFor(t.sc.state, t.sc.lib, seat), eventsFor(t.sc.state, t.sc.lib, seat, t.sc.state.events ?? [])]);
    expect([text(0), text(1), text(null)].map((s) => s.includes('Test Ogre'))).toStrictEqual([true, false, false]);
  });

  it('is cast without paying, face up, and may be declined', () => {
    const t = hidden(ogre);
    t.activate(0, 'Test Cave', 1, say(false));
    expect(t.sc.find('Test Ogre').zone).toBe('exile');
    // A free card is not turned down by a key pressed to move on.
    expect(t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.pick] : []))).toStrictEqual([true]);
    // Nobody else is told which card the question is about.
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => [p.private, JSON.stringify(p).includes('Test Ogre')])).toStrictEqual([[true, false]]);
    const again = hidden(ogre);
    again.activate(0, 'Test Cave', 1, say(true));
    expect([on(again), again.sc.find('Test Ogre').status.faceDown]).toStrictEqual([['Test Cave', 'Test Ogre'], false]);
  });

  it('a land is played: it uses the land for the turn, and only in your own turn (CR 305.2, 305.3)', () => {
    const t = hidden(basic('Forest'));
    t.activate(0, 'Test Cave', 1, say(true));
    expect([on(t), t.sc.state.players[0]?.landsPlayed]).toStrictEqual([['Forest', 'Test Cave'], 1]);
    const spent = hidden(basic('Forest'));
    (spent.sc.state.players[0] as { landsPlayed: number }).landsPlayed = 1;
    spent.activate(0, 'Test Cave', 1, say(true));
    expect(on(spent)).toStrictEqual(['Test Cave']);
    const theirs = hidden(basic('Forest'));
    turnOver(theirs);
    theirs.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep' && s.pending === null && s.turn.priority === 0, 60);
    theirs.activate(0, 'Test Cave', 1, say(true));
    expect(on(theirs)).toStrictEqual(['Test Cave']);
  });

  it('"cast the exiled card" never plays a land', () => {
    const t = hidden(basic('Forest'), card('Test Vault', 'Artifact', '{1}', 'Hideaway 4\n{T}: You may cast the exiled card without paying its mana cost.'));
    t.activate(0, 'Test Vault', 1, say(true));
    expect(on(t)).toStrictEqual(['Test Vault']);
  });

  it('a new controller of the permanent may look at the card and cast it', () => {
    const t = hidden(ogre);
    t.d.act(0, { t: 'fix', op: { op: 'control', obj: t.sc.id('Test Cave'), to: 1, until: 'permanent' } });
    const id = t.sc.id('Test Ogre');
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Ogre')).toBe(true);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1' && s.pending === null && s.turn.priority === 1, 200);
    t.activate(1, 'Test Cave', 1, say(true));
    expect(t.sc.state.objects[id]).toBeUndefined();
    expect([t.sc.find('Test Ogre').controller, t.sc.find('Test Ogre').owner]).toStrictEqual([1, 0]);
  });

  it('"when it leaves the battlefield, put the exiled card into its owner\'s hand": looks back to what it hid', () => {
    const watcher = card('Test Watcher', 'Artifact', '{1}', "Hideaway 4\nWhen Test Watcher leaves the battlefield, put the exiled card into its owner's hand.\n{T}, Sacrifice Test Watcher: You gain 1 life.");
    const t = hidden(ogre, watcher);
    t.activate(0, 'Test Watcher', 2);
    expect(t.names(t.hand(0))).toStrictEqual(['Test Ogre']);
  });

  it('the land face of a modal double-faced card: played when the front cannot be cast, asked about when it can (CR 712.11b)', () => {
    const dfc = (front: CardSpec): CardSpec => {
      const c = written(front.card.name, front.card.typeLine, front.card.manaCost, front.card.text, { back: { ...basic('Forest'), card: { ...basic('Forest').card, name: 'Test Grove' } } });
      return { ...c, card: { ...c.card, layout: 'modal_dfc' }, back: { ...(c.back as CardSpec), card: { ...(c.back as CardSpec).card, layout: 'modal_dfc' } } };
    };
    const names = (t: PlayTable): string[] => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
    const noTarget = hidden(dfc(card('Test Slay', 'Sorcery', '{B}', 'Destroy target creature.')));
    noTarget.activate(0, 'Test Cave', 1, say(true));
    expect(names(noTarget)).toStrictEqual(['Test Cave', 'Test Grove']);
    const gain = dfc(card('Test Gain', 'Sorcery', '{W}', 'You gain 3 life.'));
    for (const asLand of [true, false]) {
      const t = hidden(gain);
      const before = t.life(0);
      let n = 0;
      t.activate(0, 'Test Cave', 1, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: n++ === 0 || asLand } : undefined));
      expect([names(t).includes('Test Grove'), t.life(0) - before]).toStrictEqual(asLand ? [true, 0] : [false, 3]);
    }
  });

  it('under another player for a while: that player sees the card for as long, and having seen it is final', () => {
    const t = hidden(ogre);
    t.d.act(0, { t: 'fix', op: { op: 'control', obj: t.sc.id('Test Cave'), to: 1, until: 'permanent' } });
    expect(t.sc.state.events.some((e) => e.e.k === 'reveal' && JSON.stringify(e.e.to) === '[1]')).toBe(true);
    const u = playTable({ hands: [[cave], []], libraries: [filler, filler] });
    u.cast(0, 'Test Cave');
    const seen = (seat: number): boolean => viewFor(u.sc.state, u.sc.lib, seat).exile.flat().some((o) => o.def !== null);
    u.d.act(0, { t: 'fix', op: { op: 'control', obj: u.sc.id('Test Cave'), to: 1, until: 'endOfTurn' } });
    expect([seen(0), seen(1)]).toStrictEqual([true, true]);
    turnOver(u);
    expect([seen(0), seen(1)]).toStrictEqual([true, false]);
  });

  it('while the hidden card is being cast, and after that is taken back, the others do not learn it', () => {
    const t = hidden(card('Test Choice', 'Sorcery', '{B}', 'Target player loses 2 life.'));
    const knows = (seat: number | null): boolean => JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat)).includes('Test Choice');
    const toTargets = (): void => {
      t.d.run((s) => s.pending?.prompts[0]?.body.k === 'yesNo', 40);
      t.d.act(0, { t: 'answer', prompt: t.sc.state.pending?.prompts[0]?.id ?? '', answer: { k: 'yesNo', yes: true } });
    };
    const events = t.d.act(0, { t: 'activate', obj: t.sc.id('Test Cave'), ability: 1 }).events;
    toTargets();
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('targets');
    expect([knows(0), knows(1), knows(null)]).toStrictEqual([true, false, false]);
    expect(JSON.stringify(eventsFor(t.sc.state, t.sc.lib, 1, events))).not.toContain('Test Choice');
    t.d.act(0, { t: 'cancel' });
    expect([knows(0), knows(1), t.sc.find('Test Choice').zone]).toStrictEqual([true, false, 'exile']);
  });

  it('"exile one of them face down and put the rest on the bottom" reads the same', () => {
    expect(compileText('When ~ enters, look at the top four cards of your library. Exile one of them face down and put the rest on the bottom of your library in a random order.')[0]).toMatchObject({ conf: 'understood', effect: { steps: [{ op: 'hideaway', n: 4 }] } });
  });

  it('two of them each speak of their own card', () => {
    const t = playTable({ hands: [[cave, { ...cave, card: { ...cave.card, name: 'Second Cave', text: cave.card.text } }], []], libraries: [filler, filler] });
    t.cast(0, 'Test Cave');
    t.cast(0, 'Second Cave');
    const links = ['Test Cave', 'Second Cave'].map((n) => t.sc.find(n).linked?.exiled ?? []);
    expect([links[0]?.length, links[1]?.length, links[0]?.[0] === links[1]?.[0]]).toStrictEqual([1, 1, false]);
  });

  it('written out, and with the condition checked as the ability resolves', () => {
    const den = card('Test Den', 'Artifact', '{1}', 'When Test Den enters, look at the top four cards of your library, exile one face down, then put the rest on the bottom in a random order.\n{T}: You may play the exiled card without paying its mana cost if creatures you control have total power 4 or greater.');
    const t = hidden(ogre, den);
    t.activate(0, 'Test Den', 1, say(true));
    expect(on(t)).toStrictEqual(['Test Den']);
    const strong = playTable({ hands: [[den], []], battlefield: [[bear, placed({ ...bear, card: { ...bear.card, name: 'Second Bear' } }, {})], []], libraries: [filler, filler] });
    strong.cast(0, 'Test Den');
    strong.activate(0, 'Test Den', 1, say(true));
    expect(on(strong)).toHaveLength(4);
  });

  it.each([
    'if you control three or more creatures', 'if creatures you control have total power 10 or greater', 'if an opponent was dealt 7 or more damage this turn',
    'if each player has no cards in hand', 'if a library has twenty or fewer cards in it', 'if you attacked with three or more creatures this turn',
  ])('reads "... %s"', (when) => {
    const read = compileText('Hideaway 5\n{1}{G}, {T}: You may play the exiled card without paying its mana cost ' + when + '.');
    expect(read.map((a) => a.conf)).toStrictEqual(['understood', 'understood']);
    // Said back in English it reads as the same ability.
    const back = compileText('Hideaway 5\n' + explainAbility(read[1]!));
    expect(back[1]?.kind === 'activated' && read[1]?.kind === 'activated' && back[1].effect).toStrictEqual(read[1]?.kind === 'activated' && read[1].effect);
  });

  it('"the exiled card" on a card that hides nothing stays with the players', () => {
    expect(compileText('{T}: You may play the exiled card without paying its mana cost.').map((a) => a.conf)).not.toContain('understood');
  });
});
