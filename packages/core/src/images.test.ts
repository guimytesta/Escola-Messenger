import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ImageError, MAX_IMAGE_BYTES, detectImage, sanitizeImage } from './images.ts';

const bytes = (...parts: (number[] | string | Uint8Array)[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : [...p])));
const seg = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff, ...data];
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');

// EXIF com orientação 6 e uma "localização" reconhecível.
function exif(orientation: number) {
  const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 2,
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, // orientação (big-endian)
    0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 0x1a, // ponteiro GPS
    0, 0, 0, 0];
  return seg(0xe1, [...Buffer.from('Exif\0\0', 'latin1'), ...tiff, ...Buffer.from('GPS-LAT-23.55S', 'latin1')]);
}
const sof = (w: number, h: number) => seg(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 1, 0x11, 0]);
const jpeg = (o: { orientation?: number; w?: number; h?: number; comment?: boolean } = {}) => bytes(
  [0xff, 0xd8], seg(0xe0, [...Buffer.from('JFIF\0', 'latin1'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
  o.orientation ? exif(o.orientation) : [], o.comment ? seg(0xfe, [...Buffer.from('camera-secreta', 'latin1')]) : [],
  sof(o.w ?? 640, o.h ?? 480), seg(0xda, [1, 1, 0, 0, 0x3f, 0]), [1, 2, 3, 0xff, 0xd9]);

function chunk(type: string, data: number[]) {
  const len = data.length;
  return [len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...Buffer.from(type, 'latin1'), ...data, 0, 0, 0, 0];
}
const png = (w = 100, h = 80) => bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  chunk('IHDR', [0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 2, 0, 0, 0]),
  chunk('tEXt', [...Buffer.from('Author\0Maria Silva', 'latin1')]), chunk('eXIf', [...Buffer.from('GPS-LAT', 'latin1')]),
  chunk('sRGB', [0]), chunk('IDAT', [1, 2, 3]), chunk('IEND', []));

function webp(w = 100, h = 80, withExif = true) {
  const riffChunk = (cc: string, d: number[]) => [...Buffer.from(cc, 'latin1'), d.length & 255, (d.length >> 8) & 255, 0, 0, ...d, ...(d.length & 1 ? [0] : [])];
  const vp8x = riffChunk('VP8X', [0x0c, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, 0, (h - 1) & 255, ((h - 1) >> 8) & 255, 0]);
  const rest = [...vp8x, ...riffChunk('VP8 ', [1, 2, 3, 4, 5]), ...(withExif ? riffChunk('EXIF', [...Buffer.from('GPS-LAT-OEPS', 'latin1')]) : [])];
  const total = rest.length + 4;
  return bytes('RIFF', [total & 255, (total >> 8) & 255, 0, 0], 'WEBP', rest);
}

test('detecta o tipo pelos bytes, não pelo nome', () => {
  assert.equal(detectImage(jpeg()), 'image/jpeg');
  assert.equal(detectImage(png()), 'image/png');
  assert.equal(detectImage(webp()), 'image/webp');
  assert.equal(detectImage(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
  assert.equal(detectImage(bytes('GIF89a....')), null);
  assert.equal(detectImage(bytes('%PDF-1.4')), null);
  assert.equal(detectImage(bytes('MZ\x90\x00')), null); // executável
  assert.equal(detectImage(new Uint8Array(0)), null);
});

test('JPEG: remove GPS e comentários; mantém a orientação como único metadado', () => {
  const clean = sanitizeImage(jpeg({ orientation: 6, comment: true }));
  assert.equal(clean.mime, 'image/jpeg');
  const t = text(clean.bytes);
  assert.ok(!t.includes('GPS') && !t.includes('camera-secreta'), 'metadados vazaram');
  assert.ok(t.includes('JFIF'));
  // a orientação continua legível no EXIF mínimo
  const i = t.indexOf('Exif\0\0');
  assert.ok(i > 0);
  assert.equal(clean.bytes[i + 6 + 8 + 2 + 8], 6);
  assert.equal(clean.bytes.at(-1), 0xd9);
  assert.ok(clean.bytes.length < jpeg({ orientation: 6, comment: true }).length);
});

test('JPEG sem orientação nem metadados fica sem EXIF; orientação 1 não cria EXIF', () => {
  assert.ok(!text(sanitizeImage(jpeg({ orientation: 1 })).bytes).includes('Exif'));
  assert.ok(!text(sanitizeImage(jpeg()).bytes).includes('Exif'));
});

test('PNG: remove texto e EXIF; mantém o que desenha a imagem', () => {
  const t = text(sanitizeImage(png()).bytes);
  for (const gone of ['tEXt', 'eXIf', 'Maria Silva', 'GPS']) assert.ok(!t.includes(gone), gone);
  for (const kept of ['IHDR', 'sRGB', 'IDAT', 'IEND']) assert.ok(t.includes(kept), kept);
});

test('WebP: remove EXIF, limpa os avisos do VP8X e recalcula o tamanho', () => {
  const clean = sanitizeImage(webp(100, 80, true)).bytes;
  const t = text(clean);
  assert.ok(!t.includes('EXIF') && !t.includes('GPS'));
  assert.equal(clean[20] & 0x0c, 0); // flags EXIF/XMP desligadas
  const declared = (clean[4]! | (clean[5]! << 8) | (clean[6]! << 16)) + 8;
  assert.equal(declared, clean.length);
  assert.deepEqual(sanitizeImage(webp(100, 80, false)).bytes.length, clean.length);
});

test('recusa arquivo grande, vazio, formato errado, truncado e imagem gigante', () => {
  assert.throws(() => sanitizeImage(new Uint8Array(0)), ImageError);
  assert.throws(() => sanitizeImage(new Uint8Array(MAX_IMAGE_BYTES + 1)), /5 MB/);
  assert.throws(() => sanitizeImage(bytes('<svg></svg>')), /Formato não aceito/);
  assert.throws(() => sanitizeImage(jpeg().subarray(0, 30)), ImageError);
  assert.throws(() => sanitizeImage(png().subarray(0, 40)), ImageError);
  assert.throws(() => sanitizeImage(bytes('RIFF', [4, 0, 0, 0], 'WEBP')), ImageError);
  assert.throws(() => sanitizeImage(jpeg({ w: 30000, h: 30000 })), /megapixels/);
  assert.throws(() => sanitizeImage(png(20000, 20000)), /megapixels/);
  assert.throws(() => sanitizeImage(bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2])), ImageError); // segmento maior que o arquivo
});
