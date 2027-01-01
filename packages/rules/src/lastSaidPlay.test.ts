// Words that speak of what was last named: "its controller" after "target creature", and "that token" of a second ability (CR 607.2, 608.2c).
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, readings } from './testing/play.js';
import { beast, charm, now, ox, sorcery, tableOf } from './testing/wordingTable.js';

describe('"target creature deals damage equal to its power to ..."', () => {
  const play = (to: string, ...also: (string | number)[]) => {
    const t = tableOf([[ox('Test Calf', 1, 9)], [ox('Test Ram', 5, 9), ox('Test Ewe', 1, 9)]], { hands: [[beast('Test Thing', 'When Test Thing enters, target creature deals damage equal to its power to ' + to + '.', '3/9')], []] });
    const was = [t.life(0), t.life(1)];
    t.cast(0, 'Test Thing', aimAt(['Test Ram'], ...also.map((x) => [x])));
    return { lost: [was[0]! - t.life(0), was[1]! - t.life(1)], hit: ['Test Thing', 'Test Calf', 'Test Ram', 'Test Ewe'].map((n) => t.sc.find(n).damage) };
  };
  it('its controller is the target\'s, not that of what entered', () => {
    expect(play('its controller')).toEqual({ lost: [0, 5], hit: [0, 0, 0, 0] });
  });
  it('each other creature, itself, a target player', () => {
    expect(play('each other creature')).toEqual({ lost: [0, 0], hit: [5, 5, 0, 5] });
    expect(play('itself')).toEqual({ lost: [0, 0], hit: [0, 0, 5, 0] });
    expect(play('target player', 0)).toEqual({ lost: [5, 0], hit: [0, 0, 0, 0] });
  });
  it('"that creature" after another instruction to it', () => {
    const t = tableOf([[], [ox('Test Ram', 5, 9)]], { hands: [[beast('Test Thing', 'When Test Thing enters, tap target untapped creature and that creature deals damage equal to its power to its controller.')], []] });
    const was = t.life(1);
    t.cast(0, 'Test Thing', aimAt(['Test Ram']));
    expect([was - t.life(1), now(t, 'Test Ram').tapped ?? t.sc.find('Test Ram').status.tapped]).toEqual([5, true]);
  });
});

describe('"that token" of a second ability', () => {
  const soldier = 'create a 1/1 white Soldier creature token.';
  it.each(['exile that token', 'exile the token', 'destroy the token'])('%s: the one the first ability made', (does) => {
    const t = tableOf([[], [ox()]], { hands: [[charm('Test Flag', 'When Test Flag enters, ' + soldier + '\nWhen Test Flag leaves the battlefield, ' + does + '.'), sorcery('Test Call', soldier[0]!.toUpperCase() + soldier.slice(1)), sorcery('Test End', 'Destroy target enchantment.')], []] });
    t.cast(0, 'Test Call');
    t.cast(0, 'Test Flag');
    expect(countNamed(t, 'Soldier')).toBe(2);
    t.cast(0, 'Test End', aimAt(['Test Flag']));
    expect([now(t, 'Test Flag').zone, countNamed(t, 'Soldier')]).toEqual(['graveyard', 1]);
  });
  it('the token leaves first', () => {
    const t = tableOf([[], []], { hands: [[charm('Test Flag', 'When Test Flag enters, ' + soldier + '\nWhen the token leaves the battlefield, sacrifice Test Flag.'), sorcery('Test End', 'Destroy target creature.')], []] });
    t.cast(0, 'Test Flag');
    t.cast(0, 'Test End', aimAt(['Soldier']));
    expect(now(t, 'Test Flag').zone).toBe('graveyard');
  });
  it('left to the players where nothing, or more than one ability, makes a token', () => {
    const last = (text: string) => readings(charm('Test Flag', text)).at(-1);
    const leave = 'When Test Flag leaves the battlefield, exile that token.';
    expect(last(leave)).not.toBe('understood');
    expect(last('Whenever a creature dies, ' + soldier + '\n' + leave)).not.toBe('understood');
    expect(last('When Test Flag enters, ' + soldier + '\n{2}: Create a Treasure token.\n' + leave)).not.toBe('understood');
  });
});
