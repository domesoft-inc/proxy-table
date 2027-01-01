// A copy "except it's an artifact", "except it's an enchantment and loses all other card types": that card type alone, with
// the subtypes that went with the others gone, its supertypes and abilities kept (CR 205.1a, 707.9b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playedWhole, readCard, readings, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const look = (t: PlayTable, id: string) => { const c = chars(t.sc.state, t.sc.lib, id); return { super: c.supertypes, types: c.types, sub: c.subtypes, power: c.power, flies: c.keywords.includes('flying') }; };
const drake = (type = 'Legendary Creature — Drake'): CardSpec => readCard('Test Drake', type, '{2}', 'Flying', '3/3');

describe('enters as a copy, except it is an artifact', () => {
  const effigy = readCard('Test Effigy', 'Artifact', '{4}', 'You may have this artifact enter as a copy of any creature on the battlefield, except it\'s an artifact and it has "{T}: Add {U}." (It\'s not a creature.)\n{T}: Add {U}.');
  const made = (model: CardSpec): PlayTable => {
    const t = playedWhole({ hands: [[effigy], []], battlefield: [[], [model]], pools: ['CCCC', ''] });
    t.cast(0, 'Test Effigy', say(true));
    return t;
  };
  const mine = (t: PlayTable): string => t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]!.controller === 0)!;
  it('no creature and no Drake, still legendary and flying, with the mana ability', () => {
    const t = made(drake());
    const id = mine(t);
    expect(look(t, id)).toMatchObject({ super: ['legendary'], types: ['artifact'], sub: [], flies: true });
    expect(JSON.stringify(chars(t.sc.state, t.sc.lib, id).abilities)).toContain('"addMana"');
  });
  it('an artifact subtype stays, a land or enchantment one goes', () => {
    const a = made(drake('Artifact Creature — Vehicle Drake')), b = made(drake('Land Creature — Forest Drake')), c = made(drake('Enchantment Creature — Shrine Drake'));
    expect([a, b, c].map((t) => look(t, mine(t)).sub)).toEqual([['Vehicle'], [], []]);
  });
});

it('a token copy of the creature that died, except it is an enchantment and nothing else; declined, none', () => {
  const lord = readCard('Test Lord', 'Legendary Creature — God', '{4}', "Whenever another nontoken creature you control dies, you may exile it. If you do, create a token that's a copy of that card, except it's an enchantment and loses all other card types.", '7/5');
  const run = (yes: boolean): PlayTable => {
    const t = playedWhole({ hands: [[readCard('Test Doom', 'Sorcery', '{0}', 'Destroy target creature with flying.')], []], battlefield: [[lord, drake()], []] });
    t.cast(0, 'Test Doom', say(yes));
    return t;
  };
  const yes = run(true), no = run(false);
  const tokens = (t: PlayTable): string[] => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Test Drake');
  expect(tokens(yes).map((id) => look(yes, id))).toMatchObject([{ super: ['legendary'], types: ['enchantment'], sub: [], flies: true }]);
  expect([yes.sc.state.zones.exile.length, tokens(no).length, no.sc.state.zones.exile.length]).toEqual([1, 0, 0]);
});

it.each(["Create a token that's a copy of target creature, except it's an artifact creature.", "Create a token that's a copy of target creature, except it's an artifact and loses all creature types."])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toContain('understood');
});
