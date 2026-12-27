import { describe, expect, it } from 'vitest';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { AudioManager } from './engine.js';
import { renderAudioSettings } from './settingsSection.js';
import { getVolume } from './volumes.js';

useFakeDom();

describe('the Sound settings', () => {
  it('start the music at 40% and everything else at 70%', () => {
    expect(getVolume('music')).toEqual({ level: 40, muted: false });
    expect(getVolume('master').level).toBe(70);
    expect(getVolume('cards').level).toBe(70);
  });

  it('have a slider and a mute box for the music, and no sound files for it', () => {
    const body = new FakeElement('div');
    renderAudioSettings(asElement(body), new AudioManager());
    const rows = body.elements().filter((el) => el.className === 'audio-volume');
    const music = rows.find((row) => row.textContent.includes('Music'))!;
    const inputs = music.elements().filter((el) => el.tagName === 'input');
    expect(inputs).toHaveLength(2);
    const [slider, mute] = inputs as [FakeElement, FakeElement];
    slider.value = '25';
    slider.dispatch('input');
    mute.checked = true;
    mute.dispatch('change');
    expect(getVolume('music')).toEqual({ level: 25, muted: true });
    expect(body.textContent).not.toContain('Music sounds');
  });
});
