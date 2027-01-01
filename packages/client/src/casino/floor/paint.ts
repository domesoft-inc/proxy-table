// Pictures painted for the 3D floor: signs, screens and patterns, each a canvas laid on a surface.
import * as THREE from 'three';

export function painted(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** One of the casino's own pictures, over `ground` where it has one. */
export function picture(url: string, w: number, h: number, ground?: string): THREE.CanvasTexture {
  const texture = painted(w, h, (g) => {
    if (!ground) return;
    g.fillStyle = ground;
    g.fillRect(0, 0, w, h);
  });
  const image = new Image();
  image.onload = () => {
    const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
    // All of it, in the middle.
    const scale = Math.min(w / (image.naturalWidth || w), h / (image.naturalHeight || h));
    const iw = (image.naturalWidth || w) * scale;
    const ih = (image.naturalHeight || h) * scale;
    g.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
    texture.needsUpdate = true;
  };
  image.src = url;
  return texture;
}

export function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number): void {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 ${size}px system-ui, sans-serif`;
  const wide = g.measureText(text).width;
  if (wide > width) g.font = `900 ${Math.floor((size * width) / wide)}px system-ui, sans-serif`;
  g.fillText(text, x, y);
}

/** Lit letters on a dark board, `aspect` times as wide as it is high. */
export function neon(text: string, colour: string, aspect: number, ground = '#16040c'): THREE.CanvasTexture {
  const h = 192;
  const w = Math.round(h * aspect);
  return painted(w, h, (g) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = colour;
    g.lineWidth = 6;
    g.strokeRect(12, 12, w - 24, h - 24);
    g.shadowColor = colour;
    g.shadowBlur = 26;
    g.fillStyle = colour;
    fitText(g, text, w / 2, h / 2 + 6, w * 0.86, 112);
    fitText(g, text, w / 2, h / 2 + 6, w * 0.86, 112);
  });
}

export const carpet = (): THREE.CanvasTexture => {
  const texture = painted(512, 512, (g) => {
    g.fillStyle = '#4a0f22';
    g.fillRect(0, 0, 512, 512);
    const diamond = (x: number, y: number, r: number): void => {
      g.beginPath();
      g.moveTo(x, y - r);
      g.lineTo(x + r, y);
      g.lineTo(x, y + r);
      g.lineTo(x - r, y);
      g.closePath();
    };
    for (const [x, y] of [[0, 0], [512, 0], [0, 512], [512, 512], [256, 256]] as const) {
      diamond(x, y, 236);
      g.strokeStyle = '#a8762a';
      g.lineWidth = 7;
      g.stroke();
      diamond(x, y, 150);
      g.fillStyle = '#641631';
      g.fill();
      diamond(x, y, 70);
      g.fillStyle = '#b98632';
      g.fill();
      diamond(x, y, 38);
      g.fillStyle = '#2d1146';
      g.fill();
    }
    // The pile of the carpet.
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,220,190,0.05)' : 'rgba(0,0,0,0.12)';
      g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
};

/** Dark red marble with pale veins. */
export const marbled = (): THREE.CanvasTexture =>
  painted(1024, 1024, (g) => {
    g.fillStyle = '#26101a';
    g.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * 1024;
      const y = Math.random() * 1024;
      const r = 80 + Math.random() * 220;
      const cloud = g.createRadialGradient(x, y, 0, x, y, r);
      cloud.addColorStop(0, i % 2 ? 'rgba(96, 34, 52, 0.28)' : 'rgba(10, 4, 10, 0.4)');
      cloud.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = cloud;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 26; i++) {
      let x = Math.random() * 1024;
      let y = Math.random() * 1024;
      let way = Math.random() * Math.PI * 2;
      g.strokeStyle = `rgba(232, 190, 170, ${0.08 + Math.random() * 0.25})`;
      g.lineWidth = 0.8 + Math.random() * 2.4;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 40; k++) {
        way += (Math.random() - 0.5) * 0.9;
        g.lineTo((x += Math.cos(way) * 18), (y += Math.sin(way) * 18));
      }
      g.stroke();
    }
  });

/** A stretch of wall: dark damask over wooden panels. */
export const wallpaper = (): THREE.CanvasTexture => {
  const texture = painted(512, 1024, (g) => {
    g.fillStyle = '#4d0f26';
    g.fillRect(0, 0, 512, 1024);
    g.fillStyle = 'rgba(214, 150, 70, 0.16)';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 4; x++) {
        const cx = x * 128 + (y % 2 ? 64 : 0);
        const cy = y * 90 + 40;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.ellipse(cx, cy, 11, 38, (i * Math.PI) / 4, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    g.fillStyle = '#2b130c';
    g.fillRect(0, 720, 512, 304);
    g.fillStyle = '#d39a3a';
    g.fillRect(0, 712, 512, 12);
    g.fillRect(0, 1000, 512, 10);
    g.strokeStyle = '#8a5a24';
    g.lineWidth = 6;
    g.strokeRect(36, 760, 440, 200);
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
};

const SYMBOLS = ['7', '♦', '★', '♣', '7', '♥', 'BAR', '♠'];
/** A reel's strip, to be turned by moving it. */
export const reel = (): THREE.CanvasTexture => {
  const texture = painted(128, 1024, (g) => {
    g.fillStyle = '#fff8e6';
    g.fillRect(0, 0, 128, 1024);
    SYMBOLS.forEach((s, i) => {
      g.fillStyle = s === '7' || s === '♥' || s === '♦' ? '#d3122a' : s === '★' ? '#e39a00' : '#1b1b33';
      fitText(g, s, 64, i * 128 + 66, 112, 104);
    });
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 3 / 8);
  return texture;
};

export const playingCard = (rank: string, suit: string): THREE.CanvasTexture =>
  painted(180, 252, (g) => {
    g.fillStyle = '#fffdf5';
    g.fillRect(0, 0, 180, 252);
    g.fillStyle = suit === '♥' || suit === '♦' ? '#c8102e' : '#15161a';
    fitText(g, suit, 90, 150, 160, 130);
    fitText(g, rank, 34, 38, 60, 54);
  });
