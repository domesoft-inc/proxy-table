// "Exiled with ~" of cards a search, a look at the top of a library or a replaced draw exiled, those its controller may look at, the
// exiled card turned face up, and "the same name as the exiled card" (CR 201.2a, 406.3, 607.2a). Read, and one game each.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, pick, playedWhole, readCard, readings, say, written } from './testing/play.js';
import { defaultAnswer } from './engine.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const ant = creature('Test Ant', '{G}', 1, 1);
const toy = readCard('Test Toy', 'Artifact', '{1}', '');
const box = (text: string, type = 'Artifact') => readCard('Test Box', type, '{1}', text, type.includes('Creature') ? '2/2' : undefined);
const kill = readCard('Test Kill', 'Instant', '{B}', 'Destroy target permanent.');

const HOARD = 'When this creature enters, you may search your library for an artifact card, exile it, then shuffle.\nWhen this creature dies, you may put the exiled card into its owner\'s hand.';
const RANDOM = 'When Test Box enters, search your library for any number of artifact and/or creature cards, exile them, then shuffle.\n{4}, {T}: Choose a card at random that was exiled with Test Box. Put that card into its owner\'s hand.';
const SHELL = 'When this creature enters, look at the top four cards of your library, exile one face down, then put the rest on the bottom of your library in any order.\nWhen this creature dies, turn the exiled card face up. If it\'s a creature card, put it onto the battlefield under your control.';
const PLANS = "When this enchantment enters, exile the top two cards of your library face down.\nYou may look at the cards exiled with this enchantment, and you may play lands and cast spells from among those cards.";
const SCYTHE = 'When this artifact enters, search your library for a land card, exile it, then shuffle.\nThis artifact gets +1/+1 for each land on the battlefield with the same name as the exiled card.';
const REAVER = 'When this artifact enters, exile the top card of your library.\n{U}, Sacrifice this artifact: Counter target spell with the same name as a card exiled with this artifact.';

describe('read', () => {
  it.each([
    ['Creature — Test', HOARD], ['Artifact', RANDOM], ['Creature — Test', SHELL], ['Enchantment', PLANS], ['Artifact Creature — Test', SCYTHE], ['Artifact', REAVER],
    ['Enchantment', 'When this enchantment enters, search your library for any number of Plains cards, exile them, then shuffle.\nAt the beginning of your upkeep, you may put a card you own exiled with this enchantment into your hand.'],
    ['Artifact', '{3}, {T}: Target player exiles a card from their hand. Activate only as a sorcery.\n{1}: Choose a card exiled with this artifact. You may play that card this turn.'],
    ['Creature — Test', "When this creature enters, exile up to two target cards from a single graveyard.\nWhen this creature leaves the battlefield, return the exiled cards to their owner's graveyard."],
    ['Creature — Test', 'Trample\nHideaway 3, hideaway 3\nWhenever this creature deals combat damage to a player, if there are cards exiled with it, you may play one of them without paying its mana cost.'],
    ['Creature — Test', '{R}, {T}: Exile target instant or sorcery card from your graveyard.\n{1}{R}, {T}, Sacrifice this creature: Cast any number of cards exiled with this creature without paying their mana costs.'],
    ['Creature — Test', 'Whenever this creature deals combat damage to a player, that player exiles a card from their hand face down.\nYou may look at cards exiled with this creature, and you may play lands and cast spells from among those cards.'],
    ['Creature — Test', "If you would draw a card, exile the top card of your library face down instead.\n{B}: Return all cards exiled with Test Box to their owner's hand and you lose that much life."],
    ['Artifact — Equipment', 'When this Equipment enters, search your library for a land card, exile it, then shuffle.\nEquipped creature gets +1/+1 for each land on the battlefield with the same name as the exiled card.\nEquip {3}'],
    ['Enchantment', 'When this enchantment enters, exile target creature an opponent controls with mana value 3 or less until this enchantment leaves the battlefield.\nWhenever an opponent casts a Vampire spell with the same name as a card exiled with this enchantment, you gain 2 life.'],
    ['Creature — Test', 'When this creature enters, exile target land.\nWhenever a land an opponent controls with the same name as the exiled card enters, this creature deals 2 damage to that player.'],
    ['Enchantment — Aura Curse', "Enchant player\nAt the beginning of enchanted player's upkeep, that player exiles two cards from their graveyard."],
  ])('%s: %s', (type, text) => expect(readings(written('Test Box', type, '{1}', text, type.includes('Creature') ? { pt: '2/2' } : {})).every((c) => c === 'understood')).toBe(true));
});

describe('played', () => {
  it('a card found and exiled is the exiled card of what dies later', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[box(HOARD, 'Creature — Test'), kill], []], libraries: [[ant, toy, ant], [ant]] });
    t.cast(0, 'Test Box', both(say(true), pick('Test Toy')));
    expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Toy']);
    t.cast(0, 'Test Kill', both(aimAt(['Test Box']), say(true)));
    expect([t.names(t.hand(0)), t.names(t.sc.state.zones.exile)]).toStrictEqual([['Test Toy'], []]);
  });
  it('a creature card exiled face down is turned up and put onto the battlefield; another card stays face up in exile', () => {
    for (const taken of ['Test Ant', 'Test Toy']) {
      const t = playedWhole({ battlefield: [[], []], hands: [[box(SHELL, 'Creature — Test'), kill], []], libraries: [[ant, toy], [ant]] });
      t.cast(0, 'Test Box', pick(taken));
      const [hidden] = t.sc.state.zones.exile;
      expect(t.sc.state.objects[hidden as string]?.status.faceDown).toBe(true);
      t.cast(0, 'Test Kill', aimAt(['Test Box']));
      expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(taken === 'Test Ant' ? ['Test Ant'] : []);
      expect(t.sc.state.zones.exile.map((id) => [t.names([id])[0], t.sc.state.objects[id]?.status.faceDown])).toStrictEqual(taken === 'Test Ant' ? [] : [['Test Toy', false]]);
    }
  });
  it('its controller sees the cards it hid, an opponent does not, and they may be played', () => {
    const t = playedWhole({ battlefield: [[basic('Forest')], []], hands: [[box(PLANS, 'Enchantment')], []], libraries: [[ant, ant, ant], [ant]] });
    t.cast(0, 'Test Box');
    const seen = (seat: number): number => JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat).exile).split('Test Ant').length - 1;
    expect([t.sc.state.zones.exile.length, seen(0) > 0, seen(1)]).toStrictEqual([2, true, 0]);
  });
  it('lands with the name of the exiled one are counted, and no others', () => {
    const t = playedWhole({ battlefield: [[basic('Forest'), basic('Island')], [basic('Forest')]], hands: [[box(SCYTHE, 'Artifact Creature — Test')], []], libraries: [[basic('Forest'), ant], [ant]] });
    t.cast(0, 'Test Box', pick('Forest'));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Box')).power).toBe(4);
  });
  it('only a spell with the name of a card exiled can be countered, though its source is sacrificed for it', () => {
    for (const top of ['Test Kill', 'Test Toy']) {
      const t = playedWhole({ battlefield: [[basic('Island'), ant], []], hands: [[box(REAVER)], [kill]], libraries: [[top === 'Test Kill' ? kill : toy, ant], [ant]] });
      t.cast(0, 'Test Box');
      t.d.pass(0);
      t.d.act(1, { t: 'cast', obj: t.sc.id('Test Kill', { zone: 'hand' }), face: 'front' });
      let asked = t.sc.state.pending?.prompts[0];
      for (; asked && t.sc.state.casting; asked = t.sc.state.pending?.prompts[0]) { const plain = defaultAnswer(t.sc.state, t.sc.lib, 1); t.d.act(1, asked.body.k === 'targets' || plain?.t !== 'answer' ? { t: 'answer', prompt: asked.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ant', { zone: 'battlefield' }) }]] } } : plain); }
      const kills = t.sc.state.zones.stack[0] as string;
      if (t.sc.state.turn.priority === 1) t.d.pass(1);
      const counter = (): void => { t.activate(0, 'Test Box', 1, (prompt) => (prompt.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: kills }]] } : undefined)); };
      if (top === 'Test Kill') { counter(); expect(t.names(t.sc.state.zones.battlefield)).toContain('Test Ant'); } else expect(counter).toThrow();
    }
  });
  it('two cards of a graveyard are chosen by its owner', () => {
    const t = playedWhole({ battlefield: [[], []], hands: [[readCard('Test Spell', 'Sorcery', '{B}', 'Target player exiles two cards from their graveyard.')], []], graveyards: [[], [ant, toy, kill]], libraries: [[ant], [ant]] });
    t.cast(0, 'Test Spell', both(aimAt([1]), pick('Test Ant', 'Test Kill')));
    expect(t.names(t.sc.state.zones.exile).sort()).toStrictEqual(['Test Ant', 'Test Kill']);
  });
});
