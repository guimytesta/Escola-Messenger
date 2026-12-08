// Imagens mínimas para os testes (com metadados que precisam ser removidos).
const seg = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff, ...data];
const latin = (s: string) => [...Buffer.from(s, 'latin1')];

export function jpegWithGps(): Uint8Array {
  const tiff = [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
  return Uint8Array.from([
    0xff, 0xd8, ...seg(0xe0, [...latin('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...seg(0xe1, [...latin('Exif\0\0'), ...tiff, ...latin('GPS-LAT-23.55S-LON-46.63W')]),
    ...seg(0xfe, latin('modelo-do-celular')),
    ...seg(0xc0, [8, 0, 48, 0, 64, 1, 1, 0x11, 0]), ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 1, 2, 3, 0xff, 0xd9,
  ]);
}

export function pngSmall(): Uint8Array {
  const chunk = (type: string, d: number[]) => [d.length >>> 24, (d.length >> 16) & 255, (d.length >> 8) & 255, d.length & 255, ...latin(type), ...d, 0, 0, 0, 0];
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [0, 0, 0, 10, 0, 0, 0, 10, 8, 2, 0, 0, 0]), ...chunk('tEXt', latin('Author\0Fulano')),
    ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])]);
}

export const svgBomb = () => Uint8Array.from(latin('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
export const gif = () => Uint8Array.from(latin('GIF89a\x01\x00\x01\x00'));
