import type { NextConfig } from 'next';
import path from 'node:path';

// O caminho base é fixado no build (limitação do Next.js): o instalador constrói a imagem com ele.
const raw = process.env.BASE_PATH ?? '/';
if (!/^\/([a-z0-9-]+(\/[a-z0-9-]+)*)?$/.test(raw)) {
  throw new Error(`BASE_PATH inválido: "${raw}". Use / ou /caminho (minúsculas, números e hífens).`);
}
const basePath = raw === '/' ? '' : raw;

const config: NextConfig = {
  basePath,
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  transpilePackages: ['@escola/core', '@escola/theme', '@escola/db'],
  serverExternalPackages: ['pg', '@node-rs/argon2'],
  poweredByHeader: false,
  async headers() {
    return [
      // O Service Worker nunca fica em cache do navegador (atualizações chegam na hora) e a página
      // offline é estática, com estilo próprio.
      { source: '/sw.js', headers: [
        { key: 'content-type', value: 'application/javascript; charset=utf-8' },
        { key: 'cache-control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'content-security-policy', value: "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'" }, // o SW herda este CSP: precisa buscar a página offline
        { key: 'x-content-type-options', value: 'nosniff' },
        // O escopo é o caminho sem barra final (a tela inicial fica em /messenger), maior que a pasta do script.
        { key: 'service-worker-allowed', value: basePath || '/' },
      ] },
      { source: '/offline.html', headers: [
        { key: 'content-security-policy', value: "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'" },
        { key: 'x-content-type-options', value: 'nosniff' },
      ] },
    ];
  },
  images: { unoptimized: true },
  experimental: { authInterrupts: true, serverActions: { bodySizeLimit: '4mb' } },
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};
export default config;
