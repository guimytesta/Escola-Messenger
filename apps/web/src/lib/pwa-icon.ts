import { defaultIconPng } from '@escola/core';
import { onColor } from '@escola/theme';

const cache = new Map<string, Buffer>();

// Gera (e guarda em memória) o ícone para a cor atual.
export function cachedIcon(size: number, bg: string, fg: string): Buffer {
  const key = `${size}:${bg}:${fg}`;
  let b = cache.get(key);
  if (!b) { if (cache.size > 50) cache.clear(); b = defaultIconPng(size, bg, fg); cache.set(key, b); }
  return b;
}
export const onColorOf = (bg: string) => onColor(bg);
