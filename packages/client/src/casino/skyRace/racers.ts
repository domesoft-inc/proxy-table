// Who runs in the Sky Race, and the in-game song each brings. One each: there are eight of both.
import type { SongId } from '../../audio/songList.js';
import waffle from './art/waffle.svg';
import mossy from './art/mossy.svg';
import bolt from './art/bolt.svg';
import boo from './art/boo.svg';
import prickles from './art/prickles.svg';
import hoot from './art/hoot.svg';
import chomp from './art/chomp.svg';
import dumpling from './art/dumpling.svg';

export interface Racer {
  name: string;
  art: string;
  colour: string;
  song: SongId;
}

export const RACERS: readonly Racer[] = [
  { name: 'Sir Waffle', art: waffle, colour: '#e8a33a', song: 'march' },
  { name: 'Mossy', art: mossy, colour: '#5cab2c', song: 'tavern' },
  { name: 'Bolt', art: bolt, colour: '#2aa8d8', song: 'neon' },
  { name: 'Boo', art: boo, colour: '#8a7ad8', song: 'deep' },
  { name: 'Prickles', art: prickles, colour: '#1f9a55', song: 'dunes' },
  { name: 'Professor Hoot', art: hoot, colour: '#6a46c0', song: 'clockwork' },
  { name: 'Chomp', art: chomp, colour: '#2b6fc4', song: 'storm' },
  { name: 'Dumpling', art: dumpling, colour: '#e0607a', song: 'ball' },
];
