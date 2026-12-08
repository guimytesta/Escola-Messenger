// Inicia o worker junto com o servidor (somente no runtime Node, nunca no build).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') {
    const { startWorker } = await import('./lib/worker.ts');
    startWorker();
  }
}
