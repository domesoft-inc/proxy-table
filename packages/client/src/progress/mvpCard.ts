// The MVP's card as this player sees it: their own picture of it, wearing the frame and aura they
// gave it.
import { lookOf, type Mvp } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import { imageUrl } from '../data/imageResolver.js';
import { dress } from '../cosmetics/worn.js';
import { cardArt, ImageCache } from '../ui/cardFace.js';
import { h } from '../ui/dom.js';
import { profile } from './profile.js';

export function mvpCard(index: CardIndex, mvp?: Mvp | null): (name: string) => HTMLElement {
  return (name) => {
    // In the printing it was played in, when the server says.
    const played = mvp?.name === name ? mvp : null;
    const ref = { name, set: played?.set ?? '', num: played?.num ?? '' };
    const el = h('div.card', null, cardArt(ref, index.findCard(ref), new ImageCache((r) => imageUrl(index, r))));
    dress(el, lookOf(profile(), name));
    return el;
  };
}
