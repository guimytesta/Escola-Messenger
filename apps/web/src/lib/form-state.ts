// Estado devolvido pelas ações de formulário (sem dependências do servidor).
export interface FormState {
  status: 'idle' | 'ok' | 'error';
  message?: string;
  errors?: string[];
  link?: string; // link de acesso gerado (exibido uma única vez)
}
export const idle: FormState = { status: 'idle' };
