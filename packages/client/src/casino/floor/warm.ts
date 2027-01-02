// Gets the picture of the hall ready before it is first shown. Left to itself three.js makes every shader
// the moment something first needs it, and waits for it: the hall then stands still for ten seconds.
import * as THREE from 'three';

/** How long work goes on at a time before the page may do something else. */
const STRETCH_MS = 12;
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** To be called between the parts of something long: now and then it lets the page go on. */
export function breaks(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < STRETCH_MS) return;
    await wait(0);
    since = performance.now();
  };
}

/** Longer than a graphics card ever takes: then something else is wrong, and the hall opens all the same. */
const MOST_MS = 20_000;
/** Waits until the graphics card has done all it was given. Asked for more before that, the page would stand still. */
async function caughtUp(renderer: THREE.WebGLRenderer, gone: () => boolean): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!mark) return;
  gl.flush();
  const until = performance.now() + MOST_MS;
  while (!gone() && performance.now() < until && gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED) await wait(10);
  gl.deleteSync(mark);
}

/**
 * Makes the shaders and hands over the pictures of all that is in `scene`, for drawing into `target`.
 * `later` holds one of each thing that only comes into the hall afterwards. Stops when `gone`.
 */
export async function warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, later: THREE.Object3D, camera: THREE.Camera, target: THREE.WebGLRenderTarget, gone: () => boolean): Promise<void> {
  // A shader is made for what it draws into: for the screen itself it would be another one.
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  const made = [renderer.compileAsync(scene, camera), renderer.compileAsync(later, camera, scene)];
  renderer.setRenderTarget(was);
  await Promise.all(made);
  const pictures = new Set<THREE.Texture>();
  for (const from of [scene, later]) from.traverse((o) => {
    const { material } = o as Partial<THREE.Mesh>;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture && !value.isRenderTargetTexture && value.image) pictures.add(value);
    }
  });
  const pause = breaks();
  for (const picture of pictures) {
    await pause();
    if (gone()) return;
    renderer.initTexture(picture);
  }
  await caughtUp(renderer, gone);
}
