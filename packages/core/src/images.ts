// Validação e limpeza de imagens enviadas (JPEG, PNG, WebP), sem dependências.
// O tipo vem dos bytes, nunca do nome nem do tipo declarado. Metadados (GPS, aparelho, data, miniatura)
// são removidos antes de gravar: só a orientação do JPEG é preservada, para a foto não ficar deitada.
export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 40_000_000; // evita "bombas de descompressão"

export class ImageError extends Error {}

export function detectImage(b: Uint8Array): ImageMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  return null;
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const u16be = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const u32be = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
const u32le = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;

function checkSize(w: number, h: number) {
  if (!w || !h) throw new ImageError('Imagem inválida.');
  if (w * h > MAX_IMAGE_PIXELS) throw new ImageError('Imagem grande demais (máximo de 40 megapixels).');
}

// ------------------------------------------------------------------ JPEG

function exifOrientation(seg: Uint8Array): number {
  // seg: conteúdo do APP1 depois do comprimento ("Exif\0\0" + TIFF)
  if (seg.length < 14 || ascii(seg, 0, 4) !== 'Exif') return 1;
  const t = 6;
  const le = ascii(seg, t, 2) === 'II';
  if (!le && ascii(seg, t, 2) !== 'MM') return 1;
  const r16 = (at: number) => (le ? seg[at]! | (seg[at + 1]! << 8) : (seg[at]! << 8) | seg[at + 1]!);
  const r32 = (at: number) => (le ? u32le(seg, at) : u32be(seg, at));
  const ifd = t + r32(t + 4);
  if (ifd + 2 > seg.length) return 1;
  const n = r16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > seg.length) break;
    if (r16(e) === 0x0112) { const v = r16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
  }
  return 1;
}

function minimalExif(orientation: number): Uint8Array {
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, // "Exif\0\0"
    0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, // TIFF little-endian, IFD0 em 8
    1, 0, // uma entrada
    0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, // Orientation (SHORT)
    0, 0, 0, 0]; // sem próximo IFD
  const len = body.length + 2;
  return Uint8Array.from([0xff, 0xe1, len >> 8, len & 0xff, ...body]);
}

function sanitizeJpeg(b: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [b.subarray(0, 2)];
  let orientation = 1;
  let i = 2;
  let w = 0;
  let h = 0;
  let sawScan = false;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new ImageError('JPEG inválido.');
    while (b[i] === 0xff) i++; // preenchimento
    const m = b[i++]!;
    if (m === 0xd9) { out.push(Uint8Array.of(0xff, 0xd9)); break; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { out.push(Uint8Array.of(0xff, m)); continue; }
    if (i + 2 > b.length) throw new ImageError('JPEG truncado.');
    const len = u16be(b, i);
    if (len < 2 || i + len > b.length) throw new ImageError('JPEG truncado.');
    const seg = b.subarray(i + 2, i + len);
    const whole = b.subarray(i - 2, i + len);
    if (m === 0xe1) { if (orientation === 1) orientation = exifOrientation(seg); }
    else if (m === 0xe0 || m === 0xe2) out.push(whole); // JFIF e perfil de cor
    else if ((m >= 0xe3 && m <= 0xef) || m === 0xfe) { /* descartado: APPn e comentários */ }
    else {
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = u16be(seg, 1); w = u16be(seg, 3); }
      out.push(whole);
    }
    i += len;
    if (m === 0xda) { // início dos dados da imagem: o resto é copiado como está
      sawScan = true;
      out.push(b.subarray(i));
      break;
    }
  }
  if (!sawScan) throw new ImageError('JPEG sem imagem.');
  checkSize(w, h);
  if (orientation !== 1) out.splice(1, 0, minimalExif(orientation));
  return concat(out);
}

// ------------------------------------------------------------------- PNG

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'pHYs', 'sBIT', 'bKGD']);

function sanitizePng(b: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  let sawEnd = false;
  let first = true;
  while (i + 12 <= b.length) {
    const len = u32be(b, i);
    const type = ascii(b, i + 4, 4);
    const end = i + 12 + len;
    if (end > b.length) throw new ImageError('PNG truncado.');
    if (first) {
      if (type !== 'IHDR' || len !== 13) throw new ImageError('PNG inválido.');
      checkSize(u32be(b, i + 8), u32be(b, i + 12));
      first = false;
    }
    if (PNG_KEEP.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') { sawEnd = true; break; }
  }
  if (!sawEnd) throw new ImageError('PNG truncado.');
  return concat(out);
}

// ------------------------------------------------------------------ WebP

function sanitizeWebp(b: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let i = 12;
  let w = 0;
  let h = 0;
  while (i + 8 <= b.length) {
    const fourcc = ascii(b, i, 4);
    const size = u32le(b, i + 4);
    const end = i + 8 + size + (size & 1);
    if (i + 8 + size > b.length) throw new ImageError('WebP truncado.');
    const data = b.subarray(i + 8, i + 8 + size);
    if (fourcc === 'VP8X' && size >= 10) {
      w = 1 + (data[4]! | (data[5]! << 8) | (data[6]! << 16));
      h = 1 + (data[7]! | (data[8]! << 8) | (data[9]! << 16));
    } else if (fourcc === 'VP8 ' && size >= 10 && !w) {
      w = (data[6]! | (data[7]! << 8)) & 0x3fff; h = (data[8]! | (data[9]! << 8)) & 0x3fff;
    } else if (fourcc === 'VP8L' && size >= 5 && !w) {
      const v = u32le(data, 1); w = (v & 0x3fff) + 1; h = ((v >> 14) & 0x3fff) + 1;
    }
    if (fourcc !== 'EXIF' && fourcc !== 'XMP ') {
      const chunk = new Uint8Array(end - i > 8 + size ? 8 + size + 1 : 8 + size);
      chunk.set(b.subarray(i, i + 8 + size));
      if (fourcc === 'VP8X' && size >= 1) chunk[8] = chunk[8]! & ~0x0c; // sem os avisos de EXIF e XMP
      chunks.push(chunk);
    }
    i = end;
  }
  if (chunks.length === 0) throw new ImageError('WebP sem imagem.');
  checkSize(w, h);
  const body = concat(chunks);
  const head = new Uint8Array(12);
  head.set(b.subarray(0, 4));
  const total = body.length + 4;
  head[4] = total & 0xff; head[5] = (total >> 8) & 0xff; head[6] = (total >> 16) & 0xff; head[7] = (total >>> 24) & 0xff;
  head.set(b.subarray(8, 12), 8);
  return concat([head, body]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// Valida e limpa. Lança ImageError com mensagem para o usuário.
export function sanitizeImage(bytes: Uint8Array): { mime: ImageMime; bytes: Uint8Array } {
  if (bytes.length === 0) throw new ImageError('Arquivo vazio.');
  if (bytes.length > MAX_IMAGE_BYTES) throw new ImageError('Imagem grande demais (máximo de 5 MB).');
  const mime = detectImage(bytes);
  if (!mime) throw new ImageError('Formato não aceito. Envie JPEG, PNG ou WebP.');
  try {
    const clean = mime === 'image/jpeg' ? sanitizeJpeg(bytes) : mime === 'image/png' ? sanitizePng(bytes) : sanitizeWebp(bytes);
    return { mime, bytes: clean };
  } catch (e) {
    if (e instanceof ImageError) throw e;
    throw new ImageError('Não foi possível ler a imagem.');
  }
}
