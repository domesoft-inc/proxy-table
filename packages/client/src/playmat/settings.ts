// The "Playmat" part of the Settings window.
import { PLAYMAT_PRESETS, type PlaymatFit } from '@proxytable/shared';
import { h } from '../ui/dom.js';
import type { SettingsSection } from '../ui/settingsDialog.js';
import { encodePlaymat, PlaymatError, type Decoder } from './encode.js';
import { MOTION_PREF } from '../ui/motion.js';
import { onPref } from '../prefs.js';
import { onStill } from './moving.js';
import { paintMat } from './paint.js';
import { presetName, presetUrl } from './presets.js';
import { MAX_DIM, type PlaymatStore } from './store.js';

export function playmatSection(store: PlaymatStore, decode?: Decoder): SettingsSection {
  return {
    id: 'playmat',
    title: 'Playmat',
    group: 'board',
    order: 40,
    render(body) {
      const presets = PLAYMAT_PRESETS.map((id) => ({
        id,
        button: h('button.playmat-swatch', {
          type: 'button',
          title: presetName(id),
          style: { backgroundImage: `url("${presetUrl(id)}")` },
          onclick: () => {
            status.textContent = '';
            store.choose({ kind: 'preset', id, fit: store.fit });
          },
        }, presetName(id)),
      }));
      const status = h('p.form-error', { role: 'status' });
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
      file.addEventListener('change', () => {
        const picked = file.files?.[0];
        file.value = ''; // the same file may be picked again
        if (!picked) return;
        status.textContent = 'Preparing the picture…';
        encodePlaymat(picked, decode).then(
          (data) => {
            store.choose({ kind: 'image', data, fit: store.fit });
            status.textContent = '';
          },
          (error: unknown) => {
            status.textContent = error instanceof PlaymatError ? error.message : 'That picture could not be used.';
          },
        );
      });
      const remove = h('button.btn.small', { type: 'button', onclick: () => store.choose(null) }, 'Remove my mat');
      const preview = h('div.playmat-preview');
      const fit = h(
        'select',
        null,
        h('option', { value: 'cover' }, 'Fill the battlefield (may crop)'),
        h('option', { value: 'contain' }, 'Show the whole picture'),
      );
      fit.addEventListener('change', () => store.setFit(fit.value as PlaymatFit));
      const dim = h('input', { type: 'range', min: '0', max: String(MAX_DIM), step: '0.05' });
      dim.addEventListener('input', () => store.setDim(Number(dim.value)));
      const hide = h('input', { type: 'checkbox' });
      hide.addEventListener('change', () => store.setHideOthers(hide.checked));

      body.append(
        h('p.muted', null, 'Your mat lies behind your battlefield, and the others at the table see it too. A moving GIF or WebP may be up to 4 MB and 1080 by 1080 pixels.'),
        h('div.playmat-swatches', null, ...presets.map((p) => p.button)),
        h('label.playmat-row', null, h('span', null, 'Or your own picture'), file),
        status,
        preview,
        h('label.playmat-row', null, h('span', null, 'Fit'), fit),
        remove,
        h('label.playmat-row', null, h('span', null, 'Dim mats (only on your screen)'), dim),
        h('label.check', null, hide, 'Hide opponent custom playmats'),
      );

      const show = (): void => {
        const mat = store.mat;
        for (const { id, button } of presets) button.classList.toggle('chosen', mat?.kind === 'preset' && mat.id === id);
        preview.hidden = mat === null;
        remove.disabled = mat === null;
        paintMat(preview, mat, store.dim);
        fit.value = store.fit;
        dim.value = String(store.dim);
        hide.checked = store.hideOthers;
      };
      show();
      const offs = [store.onChange(show), onStill(show), onPref(MOTION_PREF, show)];
      return () => offs.forEach((off) => off());
    },
  };
}
