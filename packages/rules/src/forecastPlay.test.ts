// Forecast (CR 702.57) from card text to the table.
import { describe, expect, it } from 'vitest';
import { countNamed, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { viewFor } from './view.js';

const flock = readCard('Test Flock', 'Creature — Bird', '{4}{W}', 'Flying\nForecast — {1}{W}, Reveal this card from your hand: Create a 1/1 white Bird creature token with flying. (Activate only during your upkeep and only once each turn.)', '2/2');
const woods = Array.from({ length: 20 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const seen = (t: PlayTable) => JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Flock');
const offers = (t: PlayTable) => viewFor(t.sc.state, t.sc.lib, 0).myActions.filter((a) => a.action.t === 'activate').length;
/** On to the upkeep of the first seat's next turn. */
function upkeep(): PlayTable {
  const t = playTable({ hands: [[flock]], battlefield: [[basic('Plains'), basic('Plains'), basic('Plains'), basic('Plains')]], libraries: [woods, woods] });
  t.d.run((s) => s.turn.active === 0 && s.turn.step === 'upkeep' && s.turn.number > 1 && s.turn.priority === 0, 600);
  return t;
}

describe('forecast (CR 702.57)', () => {
  it('makes its token in the upkeep, once a turn, and the card stays in hand', () => {
    const t = upkeep();
    expect([seen(t), offers(t)]).toStrictEqual([false, 1]);
    t.activate(0, 'Test Flock', 1);
    expect([countNamed(t, 'Bird'), t.sc.find('Test Flock').zone, offers(t)]).toStrictEqual([1, 'hand', 0]);
  });
  it('lies open for the rest of the upkeep and is hidden again after it', () => {
    const t = upkeep();
    t.activate(0, 'Test Flock', 1);
    expect(seen(t)).toBe(true);
    t.d.run((s) => s.turn.step === 'main1' && s.turn.priority !== null, 60);
    expect([seen(t), t.sc.find('Test Flock').revealedTo]).toStrictEqual([false, []]);
  });
  it('is not offered in another step, nor in the upkeep of somebody else', () => {
    const t = playTable({ hands: [[flock]], libraries: [woods, woods] });
    expect(offers(t)).toBe(0);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep' && s.turn.priority === 0, 300);
    expect(offers(t)).toBe(0);
  });
  it('is read, and left alone with a cost that shows another card', () => {
    const all = (text: string) => readings(written('Test Card', 'Instant', '{1}', text));
    expect(all('Forecast — {W}, Reveal this card from your hand: Target creature gets +1/+1 until end of turn. (Reminder.)')).toStrictEqual(['understood']);
    expect(all('Forecast — {W}: Draw a card.')).not.toContain('understood');
  });
});
