import type { ConvStatus } from '@/lib/services/chat.ts';

export const STATUS_LABEL: Record<ConvStatus, string> = {
  open: 'Aberto', in_progress: 'Em atendimento', waiting: 'Aguardando retorno', done: 'Concluído',
};
