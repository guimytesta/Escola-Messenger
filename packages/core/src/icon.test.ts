import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { defaultIconPng, pngSize } from './icon.ts';
import { sanitizeImage } from './images.ts';

function pixel(png: Buffer, x: number, y: number): number[] {
  const { width } = pngSize(png)!;
  const at = png.indexOf(Buffer.from('IDAT')) - 4;
  const len = png.readUInt32BE(at);
  const raw = inflateSync(png.subarray(at + 8, at + 8 + len));
  const o = y * (1 + width * 4) + 1 + x * 4;
  return [...raw.subarray(o, o + 4)];
}

test('ícone padrão: PNG válido, do tamanho pedido, com as cores da escola', () => {
  for (const size of [192, 512]) {
    const png = defaultIconPng(size, '#1d4e89', '#ffffff');
    assert.deepEqual(pngSize(png), { width: size, height: size });
    const clean = sanitizeImage(png); // passa pela mesma validação dos envios
    assert.equal(clean.mime, 'image/png');
    assert.deepEqual(pixel(png, 2, 2), [0x1d, 0x4e, 0x89, 255]); // canto = cor da escola (zona segura vazia)
    assert.deepEqual(pixel(png, size >> 1, Math.round(size * 0.46)), [255, 255, 255, 255]); // centro do balão
    // dados completos: inflate rende exatamente h*(1+w*4) bytes
    const at = png.indexOf(Buffer.from('IDAT')) - 4;
    assert.equal(inflateSync(png.subarray(at + 8, at + 8 + png.readUInt32BE(at))).length, size * (1 + size * 4));
  }
});

test('ícone: tamanho e cor inválidos são recusados; pngSize ignora lixo', () => {
  assert.throws(() => defaultIconPng(8, '#000000', '#ffffff'), /Tamanho/);
  assert.throws(() => defaultIconPng(512, 'azul', '#ffffff'), /Cor/);
  assert.equal(pngSize(Buffer.from('nao e png')), null);
});
