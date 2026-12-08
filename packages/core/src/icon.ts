// Ícone padrão do aplicativo (PNG), gerado em código: fundo na cor da escola com um balão de conversa.
// O desenho fica dentro da zona segura (80% central) de ícones adaptáveis ("maskable").
import { deflateSync } from 'node:zlib';

const crcTable = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

const hex = (h: string): [number, number, number] => {
  if (!/^#[0-9a-fA-F]{6}$/.test(h)) throw new Error('Cor inválida.');
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// Cobertura (0..1) do balão no ponto (x, y) em coordenadas de 0 a 1.
function bubble(x: number, y: number): boolean {
  const cx = 0.5, cy = 0.46, r = 0.2;
  if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) return true;
  // rabinho: triângulo embaixo à esquerda
  const [ax, ay, bx, by, px, py] = [0.36, 0.60, 0.34, 0.76, 0.50, 0.64];
  const d = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const d1 = d(x, y, ax, ay, bx, by), d2 = d(x, y, bx, by, px, py), d3 = d(x, y, px, py, ax, ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

export function defaultIconPng(size: number, background: string, foreground: string): Buffer {
  if (!Number.isInteger(size) || size < 16 || size > 1024) throw new Error('Tamanho de ícone inválido.');
  const bg = hex(background), fg = hex(foreground);
  const SS = 3; // supersampling para suavizar as bordas
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) if (bubble((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size)) hit++;
      const t = hit / (SS * SS);
      const o = row + 1 + x * 4;
      raw[o] = Math.round(bg[0] + (fg[0] - bg[0]) * t);
      raw[o + 1] = Math.round(bg[1] + (fg[1] - bg[1]) * t);
      raw[o + 2] = Math.round(bg[2] + (fg[2] - bg[2]) * t);
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Lê largura e altura de um PNG (para validar o ícone enviado pela escola).
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50) return null;
  const v = Buffer.from(b.subarray(16, 24));
  return { width: v.readUInt32BE(0), height: v.readUInt32BE(4) };
}
