// A machine's flat screen while a game is on it: a canvas laid over the machine's own picture.
import * as THREE from 'three';
import { painted } from './paint.js';
import type { Host } from './play.js';

/** Someone this far off sees a moving screen painted only now and then. */
const FAR = 14;
const FAR_S = 0.25;

const READ = '#include <map_fragment>';
/**
 * A canvas repainted every frame is handed to the graphics card as it is, and its colours are read there:
 * as an sRGB texture each picture would first be fetched back from the card, which takes most of a frame.
 */
export function quick(texture: THREE.Texture): THREE.Texture {
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}
const DECODE = `${READ}
    diffuseColor.rgb = mix(pow((diffuseColor.rgb + 0.055) / 1.055, vec3(2.4)), diffuseColor.rgb / 12.92, vec3(lessThanEqual(diffuseColor.rgb, vec3(0.04045))));`;

/** What a screen with a game on it is made of. Darker than white, or the glow of the hall washes it out. */
export function screenOf(map: THREE.Texture): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(READ, `${DECODE}
    diffuseColor.rgb *= 0.694;`);
  };
  material.customProgramCacheKey = () => 'screen';
  return material;
}

export interface Screen<L> {
  /** What to paint, or null for the machine's own picture. */
  show(look: L | null): void;
  move(dt: number, away: number): void;
  /** Where the pointer is on it, in the canvas's dots. */
  under(host: Host): { x: number; y: number } | null;
}

/** `paint` says whether it wants to be called again for the next frame: something still moves. */
export function screenOn<L>(mesh: THREE.Mesh, W: number, H: number, paint: (g: CanvasRenderingContext2D, look: L, dt: number) => boolean): Screen<L> {
  const idle = mesh.material;
  const wasSeen = mesh.visible;
  let look: L | null = null;
  let dirty = false;
  let since = 0;
  /** Made when someone first plays. */
  let canvas: { g: CanvasRenderingContext2D; texture: THREE.Texture; material: THREE.Material } | null = null;
  return {
    show(next) {
      look = next;
      // The time it stood still is no part of what starts to move now.
      if (!dirty) since = 0;
      dirty = !!next;
      mesh.visible = next ? true : wasSeen;
      if (!next) return void (mesh.material = idle);
      if (!canvas) {
        const texture = quick(painted(W, H, () => {}));
        canvas = { g: (texture.image as HTMLCanvasElement).getContext('2d')!, texture, material: screenOf(texture) };
      }
      mesh.material = canvas.material;
    },
    move(dt, away) {
      since += dt;
      if (!dirty || !look || !canvas || (away > FAR && since < FAR_S)) return;
      canvas.g.setTransform(1, 0, 0, 1, 0, 0);
      dirty = paint(canvas.g, look, since);
      since = 0;
      canvas.texture.needsUpdate = true;
    },
    under(host) {
      const uv = host.on(mesh)?.uv;
      return uv ? { x: uv.x * W, y: (1 - uv.y) * H } : null;
    },
  };
}

/**
 * Shows a finished picture in its own colours. The hall's light is made ready for the eye at the very end
 * (ACES, as three.js has it), which would fade a picture that already is; so that step is undone beforehand.
 * The picture is a `quick` one.
 */
export function ownColours(material: THREE.MeshBasicMaterial, bright = 0.88): THREE.MeshBasicMaterial {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(READ, `${DECODE}
    {
      const mat3 into = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
      const mat3 out_ = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
      vec3 y = clamp(inverse(out_) * (diffuseColor.rgb * ${bright.toFixed(3)}), 0.0, 0.95);
      vec3 a = 1.0 - 0.983729 * y;
      vec3 b = 0.0245786 - 0.4329510 * y;
      vec3 c = -(0.000090537 + 0.238081 * y);
      vec3 v = (-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a);
      diffuseColor.rgb = max(inverse(into) * v * 0.6, 0.0);
    }`);
  };
  material.customProgramCacheKey = () => `own${bright}`;
  return material;
}

const images = new Map<string, HTMLImageElement>();
/** Draws a picture; false while it is still being fetched. */
export function art(g: CanvasRenderingContext2D, url: string, x: number, y: number, w: number, h: number): boolean {
  let image = images.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    images.set(url, image);
  }
  if (!image.complete) return false;
  if (image.naturalWidth) g.drawImage(image, x, y, w, h);
  return true;
}

/** Squares a strip may pass in one frame and still look sharp. */
const SHARP = 0.2;
const SMEARS = 5;
/**
 * Draws something that has gone from `was` to `now` since the last frame: smeared over that way when it is
 * fast, as an eye would see it, or it seems to jump.
 */
export function smeared(g: CanvasRenderingContext2D, was: number, now: number, draw: (at: number) => void): void {
  const many = Math.abs(now - was) > SHARP ? SMEARS : 1;
  for (let i = 0; i < many; i++) {
    // Each over the others, so that all weigh the same.
    g.globalAlpha = 1 / (i + 1);
    draw(now + ((was - now) * i) / many);
  }
  g.globalAlpha = 1;
}
