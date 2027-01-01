// What the engine reads and says, for the readings the tenth audit by play put right (../playAudit10.test.ts).
import { describe, expect, it } from 'vitest';
import { readCard } from '../testing/play.js';
import { compileText } from './compile.js';

describe('"named ~" is read with the name of the card it is printed on (CR 201.5)', () => {
  const filters = (text: string): string => JSON.stringify(readCard('Test Garrick', 'Creature — Human', '{1}', text, '1/1').extra ?? []);
  it('of creatures, of cards searched for, and of those the search may not find', () => {
    expect(filters('Each creature you control named Test Garrick gets +1/+0.')).toContain('"name":"Test Garrick"');
    expect(filters('When Test Garrick enters, search your library for a card named Test Garrick, reveal it, put it into your hand, then shuffle.')).toContain('"name":"Test Garrick"');
    expect(filters('When Test Garrick enters, search your library for up to five Human cards not named Test Garrick that each have different names, reveal them, put them into your hand, then shuffle.')).toContain('"notSelfName":"Test Garrick"');
  });
  it('a text read without a card keeps to its source', () => {
    expect(JSON.stringify(compileText('Each creature you control named ~ gets +1/+0.'))).toContain('"namedAsSelf":true');
  });
});
