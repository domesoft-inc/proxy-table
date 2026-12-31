import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, written } from './testing/play.js';
import { placed } from './testing/scenario.js';

const pup = written('Pup', 'Creature — Dog', '{G}', 'Heroic — Whenever you cast a spell that targets this creature, put a +1/+1 counter on this creature.', { pt: '1/1' });
const grow = written('Grow', 'Instant', '{G}', 'Target creature gets +1/+1 until end of turn.');

describe('a trigger on a spell that targets the creature', () => {
  it('triggers for a spell aimed at it', () => {
    const t = playTable({ hands: [[grow], []], battlefield: [[pup], []] });
    t.cast(0, 'Grow');
    expect(t.sc.find('Pup', { zone: 'battlefield' }).counters['+1/+1']).toBe(1);
  });
});

describe('a creature that comes back as an enchantment only', () => {
  it('returns once', () => {
    const wisp = written('Lasting Wisp', 'Enchantment Creature — Glimmer', '{W}', "When this creature dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment.", { pt: '2/2' });
    const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
    const t = playTable({ hands: [[zap], []], battlefield: [[wisp], []] });
    t.cast(0, 'Zaplet');
    const back = t.sc.find('Lasting Wisp', { zone: 'battlefield' });
    expect(back.zone).toBe('battlefield');
    expect(chars(t.sc.state, t.sc.lib, back.id).types).toEqual(['enchantment']);
  });
});

describe('damage to its controller is prevented', () => {
  it('takes no damage from a burn spell', () => {
    const vault = written('Still Vault', 'Land', '', 'Prevent all damage that would be dealt to you.');
    const bolt = written('Bolt', 'Instant', '{R}', 'Bolt deals 3 damage to target player or planeswalker.');
    const t = playTable({ hands: [[], [bolt]], battlefield: [[vault], []] });
    t.d.pass(0);
    t.cast(1, 'Bolt');
    expect(t.life(0)).toBe(40);
    expect(t.life(1)).toBeLessThanOrEqual(40);
  });
});

describe('a debt due at the next upkeep', () => {
  it('leaves a delayed trigger behind', () => {
    const debt = written('Late Debt', 'Instant', '{B}', "At the beginning of your next upkeep, pay {2}{B}. If you don't, you lose the game.");
    const t = playTable({ hands: [[debt], []], battlefield: [[], []] });
    t.cast(0, 'Late Debt');
    expect(t.sc.state.delayed.length).toBe(1);
  });
});

describe('how many modes an ability lets its controller choose', () => {
  it('is what its header says', () => {
    const read = written('Two Ways', 'Creature — Wizard', '{U}', 'When this creature enters, choose two —\n• Draw a card.\n• Create a Treasure token.\n• You gain 1 life.').extra[0];
    expect(JSON.stringify(read)).toContain('"min":2,"max":2');
  });
});

describe('put into a graveyard from the battlefield', () => {
  it('counts a permanent that is no creature', () => {
    const mourner = written('Quiet Mourner', 'Creature — Cleric', '{W}', 'Whenever an artifact you control is put into a graveyard from the battlefield, you gain 1 life.', { pt: '1/1' });
    const trinket = written('Trinket', 'Artifact', '{1}', 'Sacrifice this artifact: You gain 0 life.');
    const t = playTable({ battlefield: [[mourner, trinket], []] });
    t.activate(0, 'Trinket', 0);
    expect(t.life(0)).toBe(41);
  });
});

describe('permanents the legend rule leaves alone', () => {
  it('keeps both of the same name', () => {
    const mirror = written('Twin Glass', 'Artifact', '{1}', 'The "legend rule" doesn\'t apply to permanents you control.');
    const sage = written('Old Sage', 'Legendary Creature — Human', '{W}', '', { pt: '1/1' });
    const t = playTable({ hands: [[sage], []], battlefield: [[mirror, sage], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.find('Old Sage', { zone: 'hand' }).id, face: 'front' });
    t.settle();
    expect(t.sc.state.zones.battlefield.length).toBe(3);
  });
});

describe('creatures going back to their owners', () => {
  it('returns a borrowed creature', () => {
    const borrow = written('Borrow', 'Sorcery', '{R}', 'Gain control of target creature.');
    const path = written('Way Home', 'Land', '', '{T}: Each player gains control of all creatures they own.');
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[borrow], []], battlefield: [[], [cub, path]] });
    t.cast(0, 'Borrow');
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Cub', { zone: 'battlefield' }).id).controller).toBe(0);
    t.d.pass(0);
    t.activate(1, 'Way Home', 0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Cub', { zone: 'battlefield' }).id).controller).toBe(1);
  });
});

describe('a commander fetched to hand', () => {
  it('moves from the command zone', () => {
    const lantern = written('Lantern Post', 'Land', '', '{T}, Sacrifice this land: Put your commander into your hand from the command zone.');
    const chief = { ...written('Old Chief', 'Legendary Creature — Human', '{W}', '', { pt: '2/2' }), commander: true };
    const t = playTable({ battlefield: [[lantern], []], command: [[chief], []] });
    t.activate(0, 'Lantern Post', 0, (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: false } : undefined));
    expect(t.sc.find('Old Chief').zone).toBe('hand');
  });
});

describe('power that counts counters on a group', () => {
  it('adds up the counters on every permanent that fits', () => {
    const keeper = written('Sum Keeper', 'Creature — Golem', '{3}', "This creature's power is equal to the number of +1/+1 counters on lands you control.", { pt: '*/4' });
    const field = written('Plain Field', 'Land', '', '{T}: Add {G}.');
    const t = playTable({ battlefield: [[keeper, placed(field, { counters: { '+1/+1': 3 } })], []] });
    const d = chars(t.sc.state, t.sc.lib, t.sc.find('Sum Keeper').id);
    expect(d.power).toBe(3);
  });
});

describe('a creature counting what is attached to it', () => {
  it('counts only its own Auras', () => {
    const dancer = written('Rope Dancer', 'Creature — Human', '{W}', 'This creature gets +2/+2 for each Aura attached to it.', { pt: '1/1' });
    const other = written('Bystander', 'Creature — Human', '{W}', '', { pt: '1/1' });
    const ribbon = written('Ribbon', 'Enchantment — Aura', '{W}', 'Enchant creature');
    const t = playTable({ battlefield: [[dancer, other, placed(ribbon, { attachedTo: 'Rope Dancer' })], []] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Rope Dancer').id).power).toBe(3);
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Bystander').id).power).toBe(1);
  });
});

describe("the upkeep of an enchanted creature's controller", () => {
  it('takes the life from that player only', () => {
    const wound = written('Sore Spot', 'Enchantment — Aura', '{B}', "Enchant creature\nAt the beginning of the upkeep of enchanted creature's controller, that player loses 2 life.");
    const host = written('Host', 'Creature — Human', '{W}', '', { pt: '1/1' });
    const filler = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ battlefield: [[placed(wound, { attachedTo: 'Host' })], [host]], libraries: [[filler('A'), filler('B')], [filler('C'), filler('D')]] });
    for (let i = 0; i < 80 && !(t.sc.state.turn.active === 1 && t.sc.state.turn.step === 'draw'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    expect([t.life(0), t.life(1)]).toEqual([40, 38]);
  });
});

describe("losing hexproof and not being able to have it", () => {
  it('takes it from an opposing creature, and a later grant does not bring it back', () => {
    const beacon = written('Glare Tower', 'Land', '', "{1}, {T}: Until end of turn, creatures your opponents control lose hexproof and shroud and can't have hexproof or shroud.");
    const sneak = written('Sneak', 'Creature — Rogue', '{U}', 'Hexproof', { pt: '1/1' });
    const cloak = written('Cloak', 'Instant', '{G}', 'Target creature you control gains hexproof until end of turn.');
    const t = playTable({ hands: [[], [cloak]], battlefield: [[beacon], [sneak]] });
    t.activate(0, 'Glare Tower', 0);
    const has = () => chars(t.sc.state, t.sc.lib, t.sc.find('Sneak').id).keywords.includes('hexproof');
    expect(has()).toBe(false);
    t.d.pass(0);
    t.cast(1, 'Cloak');
    expect(has()).toBe(false);
  });
});

describe('targeting by size, and milling by power', () => {
  it('takes only a 1/1 creature', () => {
    const dale = written('Low Dale', 'Land', '', '{T}: Target 1/1 creature gets +1/+2 until end of turn.');
    const mote = written('Mote', 'Creature — Insect', '{G}', '', { pt: '1/1' });
    const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '3/3' });
    const t = playTable({ battlefield: [[dale, mote, ox], []] });
    t.activate(0, 'Low Dale', 0);
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Mote').id).power).toBe(2);
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Ox').id).power).toBe(3);
  });
});

describe('dying without counters', () => {
  const husk = written('Husk', 'Creature — Elemental', '{G}', 'When this creature dies, if it had no time counters on it, you gain 3 life.', { pt: '1/1' });
  const zap = written('Zaplet', 'Sorcery', '{R}', 'Destroy target creature.');
  it('pays out only when there were none', () => {
    for (const [counters, life] of [[{}, 43], [{ time: 1 }, 40]] as const) {
      const t = playTable({ hands: [[zap], []], battlefield: [[placed(husk, { counters })], []] });
      t.cast(0, 'Zaplet');
      expect(t.life(0)).toBe(life);
    }
  });
});

describe('a caster giving a land back', () => {
  it('bounces one of the caster’s lands', () => {
    const breach = written('Toll Gate', 'Enchantment', '{U}', "Whenever a player casts a spell, that player returns a land they control to its owner's hand.");
    const gain = written('Small Cheerlet', 'Instant', '{W}', 'You gain 1 life.');
    const field = written('Plain Field', 'Land', '', '{T}: Add {G}.');
    const t = playTable({ hands: [[gain], []], battlefield: [[field], [breach]] });
    t.cast(0, 'Small Cheerlet');
    expect(t.sc.find('Plain Field').zone).toBe('hand');
  });
});

describe('a bigger search when a condition holds', () => {
  it('reads "instead" before the search', () => {
    const read = written('Wild Growing', 'Sorcery', '{G}', 'Search your library for up to two basic land cards, put them onto the battlefield tapped, then shuffle. If you control a creature with power 4 or greater, instead search your library for up to three basic land cards, put them onto the battlefield tapped, then shuffle.').extra[0];
    expect(JSON.stringify(read)).toContain('"op":"if"');
    expect(JSON.stringify(read)).not.toContain('"op":"manual"');
  });
});

describe('tokens of your own making', () => {
  it('counts a token created and a token sacrificed, not another creature arriving', () => {
    const bats = written('Cave Colony', 'Creature — Bat', '{B}', 'Whenever you create or sacrifice a token, each opponent loses 1 life.', { pt: '1/1' });
    const mint = written('Mint', 'Sorcery', '{W}', 'Create a Treasure token.');
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[mint, cub], []], battlefield: [[bats], []] });
    t.cast(0, 'Cub');
    expect(t.life(1)).toBe(40);
    t.cast(0, 'Mint');
    expect(t.life(1)).toBe(39);
  });
});

describe('milling twice as much', () => {
  it('doubles what an opponent mills and nothing of your own', () => {
    const elder = written('Deep Elder', 'Enchantment', '{U}', 'If an opponent would mill one or more cards, they mill twice that many cards instead.');
    const drip = written('Drip', 'Sorcery', '{U}', 'Target player mills two cards.');
    const filler = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[drip], []], battlefield: [[elder], []], libraries: [[], ['A', 'B', 'C', 'D', 'E'].map(filler)] });
    t.cast(0, 'Drip', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect(t.sc.state.zones.graveyard[1]!.length).toBe(4);
  });
});

describe('wordings about attacking and sharing a draw', () => {
  it('reads them whole', () => {
    for (const text of ['Whenever this creature deals combat damage to a player, create two 4/4 white Angel creature tokens with flying that are attacking.',
      'Whenever this creature deals combat damage to a player, you and that player each draw that many cards.']) {
      expect(JSON.stringify(written('Test Caller', 'Creature — Angel', '{W}', text).extra)).not.toContain('"op":"manual"');
    }
  });
});

describe('winning on an empty draw', () => {
  it('wins instead of losing', () => {
    const scholar = written('Last Scholar', 'Creature — Wizard', '{U}', 'If you would draw a card while your library has no cards in it, you win the game instead.', { pt: '1/1' });
    const muse = written('Muse', 'Sorcery', '{U}', 'Draw a card.');
    const t = playTable({ hands: [[muse], []], battlefield: [[scholar], []] });
    t.cast(0, 'Muse');
    expect([t.sc.state.players[0]!.status, t.sc.state.players[1]!.status]).toEqual(['playing', 'lost']);
  });
});

describe('milling as a cost', () => {
  it('is no mana ability, as it moves a card out of a library (CR 605.1a), and gives the mana', () => {
    const toy = written('Tin Toy', 'Creature — Construct', '{2}', '{T}, Mill a card: Add {C}.', { pt: '0/1' });
    const card = written('Spare', 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ battlefield: [[toy], []], libraries: [[card], []] });
    t.activate(0, 'Tin Toy', 0);
    expect([t.sc.state.zones.graveyard[0]!.length, t.sc.state.players[0]!.pool.length]).toEqual([1, 16]);
  });
});

describe('sacrificing any number and drawing as many', () => {
  it('reads with "If you do"', () => {
    const read = written('Feast Keeper', 'Creature — Demon', '{B}', 'Whenever this creature attacks, you may sacrifice any number of other creatures. If you do, draw that many cards.').extra;
    expect(JSON.stringify(read)).not.toContain('"op":"manual"');
  });
});

describe('exiling the top card', () => {
  it('moves it to exile without milling it', () => {
    const forge = written('Old Forge', 'Artifact', '{3}', '{T}, Pay 1 life: Exile the top card of your library.');
    const card = written('Spare', 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ battlefield: [[forge], []], libraries: [[card], []] });
    t.activate(0, 'Old Forge', 0);
    expect([t.sc.find('Spare').zone, t.life(0)]).toEqual(['exile', 39]);
  });
});

describe('casting from hand without paying', () => {
  it('casts a cheap card as the spell resolves', () => {
    const gift = written('Free Pass', 'Sorcery', '{W}', 'You may cast a spell with mana value 3 or less from your hand without paying its mana cost.');
    const cheer = written('Cheerlet', 'Sorcery', '{2}{W}', 'You gain 5 life.');
    const t = playTable({ hands: [[gift, cheer], []] });
    t.cast(0, 'Free Pass', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Cheerlet')] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.life(0)).toBe(45);
  });
});

describe('protection from a colour of your choice', () => {
  it('gives the one chosen', () => {
    const ward = written('Quick Ward', 'Instant', '{W}', 'Target creature you control gains protection from the color of your choice until end of turn.');
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[ward], []], battlefield: [[cub], []] });
    t.cast(0, 'Quick Ward');
    const d = chars(t.sc.state, t.sc.lib, t.sc.find('Cub').id);
    expect(d.abilities.filter((a) => a.ir.kind === 'keyword' && a.ir.kw === 'protection').length).toBe(1);
  });
});

describe("countering a spell that was not cast from its owner's hand", () => {
  it('has no target while the only spell came from a hand', () => {
    const wash = written('Rinse', 'Instant', '{U}', "Counter target spell that wasn't cast from its owner's hand.");
    const cheer = written('Cheerlet', 'Instant', '{W}', 'You gain 5 life.');
    const t = playTable({ hands: [[cheer], [wash]] });
    t.put(0, 'Cheerlet');
    t.d.pass(0);
    expect(t.d.refuse(1, { t: 'cast', obj: t.sc.id('Rinse'), face: 'front' })).toBeTruthy();
  });
});

describe('several kinds of counter at once', () => {
  it('puts one of each on the same creature', () => {
    const gift = written('Triple Gift', 'Sorcery', '{B}', 'Put a flying counter, a deathtouch counter, and a lifelink counter on target creature.');
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[gift], []], battlefield: [[cub], []] });
    t.cast(0, 'Triple Gift');
    const d = chars(t.sc.state, t.sc.lib, t.sc.find('Cub').id);
    expect(['flying', 'deathtouch', 'lifelink'].every((k) => d.keywords.includes(k as never))).toBe(true);
  });
});

describe('the countered player drawing up to two later', () => {
  it('lets that player choose how many at the next upkeep', () => {
    const deny = written('Polite No', 'Instant', '{U}', 'Counter target spell. Its controller may draw up to two cards at the beginning of the next upkeep.');
    const cheer = written('Cheerlet', 'Instant', '{W}', 'You gain 5 life.');
    const filler = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[cheer], [deny]], libraries: [['A', 'B', 'C', 'D'].map(filler), ['E', 'F', 'G', 'H'].map(filler)] });
    t.put(0, 'Cheerlet');
    t.d.pass(0);
    t.cast(1, 'Polite No');
    const yes = (p: { body: { k: string } }) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: true } : undefined);
    for (let i = 0; i < 80 && !(t.sc.state.turn.active === 1 && t.sc.state.turn.step === 'main1'); i++) { t.settle(yes); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    expect(t.hand(0).length).toBe(2);
  });
});

describe('power from the card types in graveyards', () => {
  it('counts each type once, and one more', () => {
    const bird = written('Gloom Bird', 'Creature — Bird', '{B}', "Gloom Bird's power is equal to 1 plus the number of card types among cards in your opponents' graveyards.", { pt: '*/3' });
    const a = written('Ash', 'Sorcery', '{B}', 'You gain 1 life.');
    const b = written('Ember', 'Sorcery', '{B}', 'You gain 1 life.');
    const c = written('Husk', 'Creature — Zombie', '{B}', '', { pt: '1/1' });
    const t = playTable({ hands: [[], []], battlefield: [[bird], []], graveyards: [[], [a, b, c]] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Gloom Bird').id).power).toBe(3);
  });
});

describe('choosing a creature type as a spell resolves', () => {
  it('draws for each permanent of that type', () => {
    const census = written('Census', 'Sorcery', '{G}', 'Choose a creature type. Draw a card for each permanent you control of that type.');
    const cub = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const filler = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[census], []], battlefield: [[cub('Cub'), cub('Grizzly')], []], libraries: [['A', 'B', 'C'].map(filler), []] });
    t.cast(0, 'Census', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType' as const, type: 'Bear' } : undefined));
    expect(t.hand(0).length).toBe(2);
  });
});

describe('nothing reaches a graveyard', () => {
  it('exiles a resolved spell and a destroyed creature', () => {
    const peace = written('Quiet Ground', 'Enchantment', '{W}', 'If a card or token would be put into a graveyard from anywhere, exile it instead.');
    const bolt = written('Fellt', 'Sorcery', '{B}', 'Destroy target creature.');
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[bolt], []], battlefield: [[peace], [cub]] });
    t.cast(0, 'Fellt');
    expect([t.sc.find('Cub', { zone: 'exile' }) !== undefined, t.sc.find('Fellt', { zone: 'exile' }) !== undefined]).toEqual([true, true]);
  });
});

describe('mana that changes once a land has been played', () => {
  it('offers only the first colour before, and only the second after', () => {
    const well = written('Salt Well', 'Land', '', '{T}: Add {U}. If you played a land this turn, add {B} instead.');
    const bog = written('Bog', 'Basic Land — Swamp', '', '');
    const t = playTable({ hands: [[bog], []], battlefield: [[well], []], pools: ['', ''] });
    const tap = (ability: number) => ({ t: 'manaAbility' as const, obj: t.sc.id('Salt Well'), ability, choice: null });
    // It is one ability here, and what it adds is told as it is activated.
    expect(t.d.refuse(0, tap(1))).toContain('no mana ability with that number');
    const early = playTable({ battlefield: [[well], []], pools: ['', ''] });
    early.d.act(0, { t: 'manaAbility', obj: early.sc.id('Salt Well'), ability: 0, choice: null });
    expect(early.sc.state.players[0]!.pool.map((m) => m.type)).toEqual(['U']);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Bog'), face: 'front' });
    t.d.act(0, tap(0));
    expect(t.sc.state.players[0]!.pool.map((m) => m.type)).toEqual(['B']);
  });
});

describe('countering what was cast for free', () => {
  it('counters a spell no mana was spent on, and leaves a paid one', () => {
    const toll = written('Toll Keeper', 'Creature — Bear', '{W}', 'Whenever an opponent casts a spell, if no mana was spent to cast it, counter that spell.', { pt: '2/2' });
    const gift = written('Free Cheerlet', 'Instant', '{0}', 'You gain 5 life.');
    const paid = written('Paid Cheerlet', 'Instant', '{W}', 'You gain 3 life.');
    const t = playTable({ hands: [[gift, paid], []], battlefield: [[], [toll]] });
    t.cast(0, 'Free Cheerlet');
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Paid Cheerlet');
    expect(t.life(0)).toBe(43);
  });
});

describe('countering a spell that targets you', () => {
  it('can counter a spell aimed at its caster’s opponent only', () => {
    const jab = written('Jab', 'Instant', '{R}', 'Jab deals 3 damage to target player.');
    const ward = written('Ward Off', 'Instant', '{W}', 'Counter target spell that targets you.');
    const t = playTable({ hands: [[jab], [ward]] });
    t.put(0, 'Jab', (p) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ player: 1 as const }]] } : undefined));
    t.d.pass(0);
    t.cast(1, 'Ward Off');
    expect(t.life(1)).toBe(40);
  });
});

describe('copying a spell and sending the original home', () => {
  it('leaves the original in hand and resolves the copy', () => {
    const cheer = written('Cheerlet', 'Instant', '{W}', 'You gain 5 life.');
    const turn = written('Back Turn', 'Instant', '{U}', "Copy target instant or sorcery spell, then return it to its owner's hand. You may choose new targets for the copy.");
    const t = playTable({ hands: [[cheer], [turn]] });
    t.put(0, 'Cheerlet');
    t.d.pass(0);
    t.cast(1, 'Back Turn');
    t.settle();
    expect([t.sc.find('Cheerlet', { zone: 'hand' }) !== undefined, t.life(1), t.life(0)]).toEqual([true, 45, 40]);
  });
});

describe('counting what is attached, and what attacks you', () => {
  it('counts only Auras on creatures', () => {
    const boon = written('Boon', 'Enchantment — Aura', '{W}', "Enchant creature\nEnchanted creature gets +1/+1 for each Aura you control that's attached to a creature.");
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[boon], []], battlefield: [[cub], []] });
    t.cast(0, 'Boon', (p) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id('Cub') }]] } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Cub').id).power).toBe(3);
  });
});

describe('an Aura that brings its creature back', () => {
  it('returns it when it is exiled', () => {
    const tether = written('Tether', 'Enchantment — Aura', '{W}', 'Enchant permanent\nWhen enchanted permanent dies or is put into exile, return that card to the battlefield under your control.');
    const gone = written('Banish', 'Instant', '{W}', 'Exile target creature.');
    const cub = written('Cub', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[tether, gone], []], battlefield: [[cub], []] });
    const at = (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id('Cub') }]] } : undefined);
    t.cast(0, 'Tether', at);
    t.cast(0, 'Banish', at);
    t.settle();
    expect(t.sc.find('Cub', { zone: 'battlefield' })).toBeTruthy();
  });
});

describe('a granted crew number', () => {
  it('lets a small creature crew a big Vehicle', () => {
    const mate = written('Deck Boss', 'Creature — Pilot', '{W}', 'Vehicles you control have crew 1.', { pt: '1/1' });
    const ship = written('Big Barge', 'Artifact — Vehicle', '{3}', 'Crew 6', { pt: '5/5' });
    const t = playTable({ battlefield: [[mate, ship], []] });
    t.activate(0, 'Big Barge', 3, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects' as const, objs: [t.sc.id('Deck Boss')] } : undefined));
    expect(chars(t.sc.state, t.sc.lib, t.sc.find('Big Barge').id).types).toContain('creature');
  });
});

describe('only when cast from hand', () => {
  it('draws for a creature cast from hand', () => {
    const owl = written('Hand Owl', 'Creature — Bird', '{U}', 'When this creature enters, if you cast it from your hand, draw a card.', { pt: '1/1' });
    const filler = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[owl], []], libraries: [['A', 'B'].map(filler), []] });
    t.cast(0, 'Hand Owl');
    expect(t.hand(0).length).toBe(1);
  });
});

describe('losing life unless a card is discarded', () => {
  it('takes the life from a player who keeps the card', () => {
    const toll = written('Bitter Toll', 'Enchantment', '{B}', 'Whenever an opponent casts a spell, that player loses 5 life unless they discard a card.');
    const cheer = written('Cheerlet', 'Instant', '{W}', 'You gain 1 life.');
    const spare = written('Spare', 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[cheer, spare], []], battlefield: [[], [toll]] });
    t.cast(0, 'Cheerlet', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo' as const, yes: false } : undefined));
    expect(t.life(0)).toBe(36);
  });
});

describe('each player searching in turn', () => {
  it('puts a basic land onto the battlefield for both', () => {
    const fair = written('Fair Share', 'Sorcery', '{G}', 'Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles.');
    const plain = (n: string) => written(n, 'Basic Land — Plains', '', '');
    const t = playTable({ hands: [[fair], []], libraries: [[plain('Plains A')], [plain('Plains B')]] });
    t.cast(0, 'Fair Share', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects' as const, objs: p.body.from.slice(0, 1) } : undefined));
    expect([t.sc.find('Plains A').zone, t.sc.find('Plains B').zone]).toEqual(['battlefield', 'battlefield']);
  });
});

describe('an opponent losing life instead of gaining it', () => {
  it('takes the life away', () => {
    const rot = written('Sour Gift', 'Enchantment', '{B}', 'If an opponent would gain life, that player loses that much life instead.');
    const cheer = written('Cheerlet', 'Instant', '{W}', 'You gain 5 life.');
    const t = playTable({ hands: [[cheer], []], battlefield: [[], [rot]] });
    t.cast(0, 'Cheerlet');
    expect(t.life(0)).toBe(35);
  });
});

describe('lands entering untapped whatever they say', () => {
  it('leaves a tapped-entry land untapped', () => {
    const porch = written('Porch', 'Artifact', '{2}', 'Gates you control enter untapped.');
    const door = written('Old Door', 'Land — Gate', '', 'This land enters tapped.\n{T}: Add {W}.');
    const t = playTable({ hands: [[door], []], battlefield: [[porch], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Old Door'), face: 'front' });
    t.settle();
    expect(t.sc.find('Old Door').status.tapped).toBe(false);
  });
});

describe('an extra mana from one kind of land', () => {
  it('gives a Swamp two black', () => {
    const ghast = written('Bog Elder', 'Creature — Spirit', '{B}', 'Whenever you tap a Swamp for mana, add an additional {B}.', { pt: '2/2' });
    const bog = written('Bog', 'Basic Land — Swamp', '', '');
    const t = playTable({ battlefield: [[ghast, bog], []] });
    const before = t.sc.state.players[0]!.pool.length;
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Bog'), ability: 0, choice: null });
    expect(t.sc.state.players[0]!.pool.length - before).toBe(2);
  });
});

describe('mana later for the spell countered', () => {
  it('adds its mana value at the next main phase', () => {
    const big = written('Big Cheerlet', 'Instant', '{3}{W}', 'You gain 5 life.');
    const sip = written('Mana Sip', 'Instant', '{U}{U}', "Counter target spell. At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value.");
    const filler = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[big], [sip]], libraries: [['A', 'B', 'C'].map(filler), ['D', 'E', 'F'].map(filler)] });
    t.put(0, 'Big Cheerlet');
    t.d.pass(0);
    t.cast(1, 'Mana Sip');
    for (let i = 0; i < 80 && !(t.sc.state.turn.active === 1 && t.sc.state.turn.step === 'main1'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    t.settle();
    expect(t.sc.state.players[1]!.pool.filter((m) => m.type === 'C').length).toBeGreaterThanOrEqual(4);
  });
});

describe('drawing the library and putting one back', () => {
  it('puts the chosen card on top and keeps a big hand', () => {
    const spell = written('All At Once', 'Sorcery', '{U}{U}', 'Draw cards equal to the number of cards in your library, then put a card from your hand on top of your library. You have no maximum hand size until your next turn.');
    const card = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[spell], []], libraries: [['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map(card), []] });
    t.cast(0, 'All At Once', (p, x) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [x.sc.id('C')] } : undefined));
    expect(t.sc.find('C').zone).toBe('library');
    expect(t.hand(0).length).toBe(9);
    for (let i = 0; i < 40 && t.sc.state.turn.active === 0 && t.sc.state.turn.priority !== null; i++) t.d.pass(t.sc.state.turn.priority);
    expect(t.sc.state.turn.active).toBe(1);
    expect(t.hand(0).length).toBe(9);
  });
});

describe('an aura that turns a creature into a bug', () => {
  it('loses its types and abilities but cannot die to damage', () => {
    const bug = written('Bugging', 'Enchantment — Aura', '{1}{W}', 'Enchant creature\nEnchanted creature is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types.');
    const elder = written('Elder Drake', 'Creature — Dragon', '{5}', 'Flying', { pt: '6/6' });
    const t = playTable({ hands: [[bug], []], battlefield: [[], [elder]] });
    t.cast(0, 'Bugging', (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id('Elder Drake') }]] } : undefined));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Elder Drake'));
    expect([d.power, d.toughness, d.subtypes, d.types.includes('artifact'), d.abilities.length]).toStrictEqual([0, 1, ['Insect'], true, 1]);
  });
});

describe('protection from cheap things', () => {
  it('cannot be targeted by a cheap spell, can by a dear one', () => {
    const big = written('Tall Engine', 'Artifact Creature — Golem', '{7}', 'Void Shields — Protection from mana value 3 or less', { pt: '10/10' });
    const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
    const boom = written('Boom', 'Instant', '{3}{R}', 'Destroy target creature.');
    const t = playTable({ hands: [[zap, boom], []], battlefield: [[], [big]] });
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Zaplet'), face: 'front' })).toContain('no legal target');
    t.cast(0, 'Boom', (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id('Tall Engine') }]] } : undefined));
    expect(t.sc.find('Tall Engine').zone).toBe('graveyard');
  });
});

describe('spells cast out of turn', () => {
  it('makes a token only for one cast on somebody else\'s turn', () => {
    const horn = written('Herd Horn', 'Enchantment', '{G}', "Whenever an opponent casts a spell, if it's not their turn, create a 3/3 green Elephant creature token.");
    const quip = written('Quip', 'Instant', '{U}', 'Draw a card.');
    const later = written('Later Quip', 'Instant', '{U}', 'Draw a card.');
    const card = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[quip], [later]], battlefield: [[], [horn]], libraries: [['A', 'B', 'C'].map(card), ['D', 'E', 'F'].map(card)] });
    const herd = () => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).subtypes.includes('Elephant')).length;
    t.cast(0, 'Quip');
    expect(herd()).toBe(0);
    t.d.pass(0);
    t.cast(1, 'Later Quip');
    expect(herd()).toBe(0);
  });
  it('sees an instant on another turn', () => {
    const horn = written('Herd Horn', 'Enchantment', '{G}', "Whenever an opponent casts a spell, if it's not their turn, create a 3/3 green Elephant creature token.");
    const quip = written('Quip', 'Instant', '{U}', 'You gain 1 life.');
    const t = playTable({ hands: [[], [quip]], battlefield: [[horn], []] });
    t.d.pass(0);
    t.cast(1, 'Quip');
    expect(t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).subtypes.includes('Elephant')).length).toBe(1);
  });
});

describe('everybody throwing their hand away', () => {
  it('discards every hand, then draws seven', () => {
    const wheel = written('Spin', 'Sorcery', '{R}', 'Each player discards their hand, then draws seven cards.');
    const card = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const many = (p: string) => Array.from({ length: 10 }, (_, i) => card(p + i));
    const t = playTable({ hands: [[wheel, card('H1')], [card('H2'), card('H3'), card('H4')]], libraries: [many('a'), many('b')] });
    t.cast(0, 'Spin');
    expect([t.hand(0).length, t.hand(1).length, t.sc.state.zones.graveyard[1]!.length]).toStrictEqual([7, 7, 3]);
  });
});

describe('lands counted by their different names', () => {
  it('counts names, not lands, and gates lend their colours', () => {
    const field = written('Old Field', 'Land', '', 'Whenever this land or another land you control enters, if you control three or more lands with different names, create a 2/2 black Zombie creature token.');
    const gate = written('Red Door', 'Land — Gate', '', '{T}: Add {R}.');
    const lock = written('Other Door', 'Land — Gate', '', '{T}: Add one mana of any color that a Gate you control could produce.');
    const twin = written('Field Two', 'Land', '', '{T}: Add {G}.');
    const t = playTable({ hands: [[twin], []], battlefield: [[field, gate, lock], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Field Two'), face: 'front' });
    t.settle();
    expect(t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).subtypes.includes('Zombie')).length).toBe(1);
    const before = t.sc.state.players[0]!.pool.length;
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Other Door'), ability: 0, choice: 0 });
    expect(t.sc.state.players[0]!.pool.slice(before).map((m) => m.type)).toStrictEqual(['R']);
  });
});

describe('what follows a distribution', () => {
  it('gives every creature that got counters the keyword', () => {
    const spell = written('Spread Cheerlet', 'Sorcery', '{G}', 'Distribute three +1/+1 counters among up to three target creatures. Those creatures gain vigilance until end of turn.');
    const bear = (n: string) => written(n, 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[spell], []], battlefield: [[bear('A'), bear('B'), bear('C')], []] });
    t.cast(0, 'Spread Cheerlet', (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id('A') }, { obj: x.sc.id('B') }, { obj: x.sc.id('C') }]] } : undefined));
    expect(['A', 'B', 'C'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).keywords.includes('vigilance'))).toStrictEqual([true, true, true]);
  });
});

describe('a spell that rebounds', () => {
  it('is exiled and cast again for free at the next upkeep', () => {
    const balm = written('Twice Balm', 'Instant', '{W}', 'You gain 2 life.\nRebound');
    const card = (n: string) => written(n, 'Sorcery', '{W}', 'You gain 1 life.');
    const t = playTable({ hands: [[balm], []], libraries: [['A', 'B', 'C'].map(card), ['D', 'E', 'F'].map(card)] });
    t.cast(0, 'Twice Balm');
    expect([t.life(0), t.sc.find('Twice Balm').zone]).toStrictEqual([42, 'exile']);
    for (let i = 0; i < 80 && t.life(0) === 42; i++) {
      t.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority);
    }
    expect([t.life(0), t.sc.find('Twice Balm').zone]).toStrictEqual([44, 'graveyard']);
  });
});

describe('cheaper spells aimed at creatures', () => {
  it('takes two off a spell that targets a creature', () => {
    const duel = written('Duelist', 'Creature — Human', '{B}', 'Spells you cast that target a creature cost {2} less to cast.', { pt: '2/2' });
    const slay = written('Slaylet', 'Instant', '{2}{B}', 'Destroy target creature.');
    const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ pools: ['B', ''], hands: [[slay], []], battlefield: [[duel], [bear]] });
    t.cast(0, 'Slaylet', (p, x) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id('Bear') }]] } : undefined));
    expect(t.sc.find('Bear').zone).toBe('graveyard');
  });
});

describe('nobody may attack this turn', () => {
  it('holds for a creature that arrives afterwards', () => {
    const hush = written('Hushlet', 'Instant', '{W}', "Creatures can't attack this turn.");
    const late = written('Rush', 'Creature — Bear', '{G}', 'Flash\nHaste', { pt: '2/2' });
    const t = playTable({ hands: [[late, hush], []] });
    t.cast(0, 'Hushlet');
    t.cast(0, 'Rush');
    for (let i = 0; i < 10 && t.sc.state.turn.step !== 'declareAttackers' && t.sc.state.turn.step !== 'main2' && t.sc.state.turn.priority !== null; i++) t.d.pass(t.sc.state.turn.priority);
    expect(t.sc.state.pending?.prompts[0]?.body.k).not.toBe('attackers');
  });
});

describe('untapping your own creature as a cost', () => {
  it('asks for a tapped one and untaps it', () => {
    const well = written('Well', 'Artifact', '{2}', '{T}, Untap a tapped creature you control: Draw a card.');
    const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ battlefield: [[well, bear], []], libraries: [[written('Card', 'Sorcery', '{G}', 'Draw a card.'), written('Card', 'Sorcery', '{G}', 'Draw a card.')], []] });
    t.sc.find('Bear').status.tapped = true;
    t.activate(0, 'Well', 0);
    expect(t.sc.find('Bear').status.tapped).toBe(false);
  });
});

describe('spells given convoke', () => {
  it('can be paid for by tapping a creature', () => {
    const forge = written('Forge', 'Enchantment', '{2}', 'Artifact spells you cast have convoke.');
    const rock = written('Rock', 'Artifact', '{1}', '');
    const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const t = playTable({ hands: [[rock], []], battlefield: [[forge, bear], []], pools: ['', ''] });
    t.cast(0, 'Rock', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [...p.body.from] } : undefined));
    expect(t.sc.find('Rock').zone).toBe('battlefield');
    expect(t.sc.find('Bear').status.tapped).toBe(true);
  });
});

describe('a counter, then when you do', () => {
  const text = 'Whenever a land you control enters, put a quest counter on this enchantment. When you do, if it has two or more quest counters on it, put a +1/+1 counter on target creature you control. It gains trample until end of turn.';
  it('waits for enough counters, and gives trample to the creature', () => {
    const climb = written('Climb', 'Enchantment', '{G}', text);
    const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });
    const wood = written('Wood', 'Basic Land — Forest', '', '');
    const t = playTable({ hands: [[wood], []], battlefield: [[climb, bear], []] });
    const aim = (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: t.sc.id('Bear') }]] } : undefined);
    t.sc.find('Climb').counters.quest = 1;
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Wood'), face: 'front' });
    t.settle(aim);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Bear')).power).toBe(3);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Bear')).keywords).toContain('trample');
  });
});

describe('Dragonforce', () => {
  const text = 'Dragonforce (Choose one and pay its cost.)\n+ {2} — Draw a card.\n+ {3} — You gain 5 life.';
  const spell = () => written('Surge', 'Instant', '{U}', text);
  const second = (p: { body: { k: string } }) => (p.body.k === 'modes' ? { k: 'modes' as const, modes: [1] } : undefined);
  it('charges the cost of the mode chosen', () => {
    const t = playTable({ hands: [[spell()], []], pools: ['UCC', ''] });
    expect(() => t.cast(0, 'Surge', second)).toThrow();
  });
  for (const [name, type] of [['Wyrm', 'Creature — Dragon'], ['Scalekin', 'Creature — Dragonborn Warrior']] as const) {
    it('waives it with a ' + name, () => {
      const t = playTable({ hands: [[spell()], []], battlefield: [[written(name, type, '{R}', '', { pt: '2/2' })], []], pools: ['U', ''] });
      t.cast(0, 'Surge', second);
      expect(t.life(0)).toBe(45);
    });
  }
});

describe('cast again from the graveyard', () => {
  const text = 'Target player mills X cards. If this spell was cast from a graveyard, that player mills twice that many cards instead.\nFlashback {X}{U}';
  const card = written('Delve Deeper', 'Sorcery', '{X}{U}', text);
  const filler = written('Card', 'Sorcery', '{G}', 'Draw a card.');
  const choose = (p: { body: { k: string } }) => (p.body.k === 'x' ? { k: 'x' as const, x: 2 } : p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ player: 1 }]] } : undefined);
  it('mills twice as many', () => {
    const t = playTable({ graveyards: [[card], []], libraries: [[], Array.from({ length: 10 }, () => filler)] });
    t.cast(0, 'Delve Deeper', choose);
    expect(t.sc.state.zones.graveyard[1]).toHaveLength(4);
  });
  it('mills X from the hand', () => {
    const t = playTable({ hands: [[card], []], libraries: [[], Array.from({ length: 10 }, () => filler)] });
    t.cast(0, 'Delve Deeper', choose);
    expect(t.sc.state.zones.graveyard[1]).toHaveLength(2);
  });
});

describe('a named token made when the counters run out', () => {
  it('sacrifices the land and makes it', () => {
    const depths = written('Deep Well', 'Land', '', 'When this land has no ice counters on it, sacrifice it. If you do, create Grim Sleeper, a legendary 20/20 black Avatar creature token with flying and indestructible.');
    const t = playTable({ battlefield: [[depths], []] });
    t.d.pass(0);
    t.settle();
    const names = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).name);
    expect(names).toEqual(['Grim Sleeper']);
  });
});

describe('when you proliferate', () => {
  it('brings the card back from the graveyard', () => {
    const wing = written('Wing', 'Creature — Bird', '{B}', 'Whenever you proliferate, return this card from your graveyard to your hand.', { pt: '2/1' });
    const spread = written('Spread', 'Instant', '{U}', 'Proliferate.');
    const t = playTable({ hands: [[spread], []], graveyards: [[wing], []] });
    t.cast(0, 'Spread');
    expect(t.sc.find('Wing').zone).toBe('hand');
  });
});

describe('a player with few cards', () => {
  const rack = () => written('Rack', 'Artifact', '{1}', "At the beginning of each opponent's upkeep, if that player has one or fewer cards in hand, they lose 2 life.");
  const card = written('Card', 'Sorcery', '{G}', 'Draw a card.');
  for (const [held, life] of [[0, 38], [3, 40]] as const) {
    it('with ' + held + ' in hand', () => {
      const t = playTable({ battlefield: [[rack()], []], hands: [[], Array.from({ length: held }, () => card)], libraries: [[card, card], [card, card]] });
      for (let i = 0; i < 80 && !(t.sc.state.turn.active === 1 && t.sc.state.turn.step === 'draw'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
      expect(t.life(1)).toBe(life);
    });
  }
});
