// Several tokens made at once, the player's choice among named ones, and tokens told by a name (CR 111.2, 111.4, 608.2d).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readCard, option } from './testing/play.js';

const made = (text: string, extra: string[] = [], answers: Parameters<ReturnType<typeof playTable>['cast']>[2] = undefined): { t: ReturnType<typeof playTable>; tokens: string[] } => {
  const t = playTable({ hands: [[readCard('Test Spell', 'Sorcery', '{R}', text)], []], battlefield: [extra.map((x, i) => readCard('Test Witness ' + i, 'Enchantment', '{1}', x)), []] });
  t.cast(0, 'Test Spell', answers);
  const tokens = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((c) => !c.name.startsWith('Test Witness')).map((c) => (c.supertypes.includes('legendary') ? '*' : '') + c.name + (c.power === null ? '' : ' ' + c.power + '/' + c.toughness));
  return { t, tokens: tokens.sort() };
};

describe('tokens', () => {
  it('several in one instruction', () => {
    expect(made('Create a Clue token and a Food token.').tokens).toStrictEqual(['Clue', 'Food']);
    expect(made('Create a 1/1 green Squirrel creature token, a 0/3 blue Crab creature token, and two Treasure tokens.').tokens).toStrictEqual(['Crab 0/3', 'Squirrel 1/1', 'Treasure', 'Treasure']);
  });
  it('they are created together: one trigger, and each kind doubled', () => {
    const { t, tokens } = made('Create a Clue token and a Food token.', ['Whenever one or more artifacts you control enter, you gain 1 life.', 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.']);
    expect([tokens, t.life(0)]).toStrictEqual([['Clue', 'Clue', 'Food', 'Food'], 41]);
  });
  it('one of several, by choice', () => {
    const text = 'Create your choice of a Clue token, a Food token, or a Treasure token.';
    expect(made(text, [], option(0)).tokens).toStrictEqual(['Clue']);
    expect(made(text, [], option(2)).tokens).toStrictEqual(['Treasure']);
  });
  it('a name of small words, and the name in its own ability', () => {
    expect(made('Create Ember, Friend to Bears, a legendary 3/3 green Wolf creature token.').tokens).toStrictEqual(['*Ember, Friend to Bears 3/3']);
    expect(made('Create Ember, a legendary blue Ox creature token with "Ember\'s power and toughness are each equal to your life total."').tokens).toStrictEqual(['*Ember 40/40']);
    expect(made('Create a colorless artifact token named Lantern with "{T}, Sacrifice this token: Draw a card."').tokens).toStrictEqual(['Lantern']);
  });
});
