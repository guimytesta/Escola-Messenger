import { housekeeping, processBatch } from './outbox.ts';

// Worker em segundo plano, dentro do processo do app (uma peça a menos para a escola operar).
// A fila usa SKIP LOCKED: se um dia houver mais de uma instância, ou um contêiner separado, nada se duplica.
interface WorkerState { started: boolean; timer?: NodeJS.Timeout; lastHousekeeping: number }
const g = globalThis as unknown as { __escolaWorker?: WorkerState };

export function startWorker(): void {
  if (process.env.DISABLE_WORKER === '1') return;
  const state = (g.__escolaWorker ??= { started: false, lastHousekeeping: 0 });
  if (state.started) return;
  state.started = true;

  const tick = async () => {
    let busy = false;
    try {
      busy = (await processBatch(20)) > 0;
      if (Date.now() - state.lastHousekeeping > 3600_000) { state.lastHousekeeping = Date.now(); await housekeeping(); }
    } catch (e) {
      console.error('Worker:', e instanceof Error ? e.message : e);
    }
    state.timer = setTimeout(tick, busy ? 200 : 2000);
    state.timer.unref?.();
  };
  state.timer = setTimeout(tick, 3000);
  state.timer.unref?.();
}

export function stopWorker(): void {
  const s = g.__escolaWorker;
  if (s?.timer) clearTimeout(s.timer);
  if (s) s.started = false;
}
