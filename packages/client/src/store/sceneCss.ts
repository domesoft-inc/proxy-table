// The rules a theme's scene is laid out and moved by (themeStage.ts hangs the scene). Apart from the
// scene itself because the app's own stylesheet for cosmetics always carries them, also while no
// theme is loaded.
export const SCENE_CSS = [
  '.pts{position:absolute;inset:0;overflow:hidden;container-type:size;pointer-events:none;}',
  '.pts::after{content:"";position:absolute;inset:0;background:radial-gradient(ellipse at 50% 45%,transparent 45%,rgb(0 0 0 / 55%) 100%);}',
  '.pts-box{position:absolute;left:50%;top:50%;width:max(100cqw,177.78cqh);height:max(100cqh,56.25cqw);translate:-50% -50%;}',
  '.pts-box>img,.pts-piece>img{position:absolute;left:0;top:0;width:100%;height:100%;display:block;}',
  '.pts-piece{position:absolute;}',
  '@keyframes pts-drift{50%{transform:translateX(var(--dx));}}',
  '@keyframes pts-bob{50%{transform:translateY(var(--dy));}}',
  '@keyframes pts-sway{0%,100%{transform:rotate(calc(-1 * var(--turn)));}50%{transform:rotate(var(--turn));}}',
  '@keyframes pts-spin{to{transform:rotate(360deg);}}',
  '@keyframes pts-fly{from{transform:translate(calc(-1 * var(--dx)),calc(-1 * var(--dy)));}to{transform:translate(var(--dx),var(--dy));}}',
  '@keyframes pts-fall{to{transform:translateY(100%);}}',
  '@keyframes pts-rise{to{transform:translateY(-100%);}}',
  '@keyframes pts-twinkle{50%{opacity:0.2;}}',
  '@keyframes pts-flicker{20%{opacity:0.72;}40%{opacity:0.96;}65%{opacity:0.55;}80%{opacity:0.9;}}',
].join('');
