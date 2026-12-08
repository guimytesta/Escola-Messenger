// Tabela de correspondência da auditoria: cada ação gravada em audit_log vira uma ABA do aplicativo, um BALÃO
// (bloco dentro da aba) e um texto legível. Ação nova sem entrada cai em "Outros > Outros" (a lista abaixo
// precisa acompanhar o código; há teste que confere as ações usadas nos serviços).
export interface AuditClass { tab: string; balloon: string; label: string }

const T = { day: 'Dia a dia', com: 'Comunicação', adm: 'Administrativo', ger: 'Gerenciar', other: 'Outros' } as const;

export const AUDIT_MAP: Record<string, AuditClass> = {
  'attendance.changed': { tab: T.day, balloon: 'Frequência', label: 'Frequência alterada' },
  'routine.created': { tab: T.day, balloon: 'Rotina', label: 'Item da rotina lançado' },
  'routine.deleted': { tab: T.day, balloon: 'Rotina', label: 'Item da rotina apagado' },
  'routine.class_note_saved': { tab: T.day, balloon: 'Rotina', label: 'Observação da turma salva' },
  'event.created': { tab: T.day, balloon: 'Calendário', label: 'Evento criado' },
  'event.deleted': { tab: T.day, balloon: 'Calendário', label: 'Evento removido' },

  'post.created': { tab: T.com, balloon: 'Recados', label: 'Recado publicado' },
  'post.updated': { tab: T.com, balloon: 'Recados', label: 'Recado alterado, fixado ou arquivado' },
  'conversation.created': { tab: T.com, balloon: 'Conversas', label: 'Conversa aberta' },
  'conversation.status_changed': { tab: T.com, balloon: 'Conversas', label: 'Situação do atendimento alterada' },
  'health.alert_created': { tab: T.com, balloon: 'Alertas', label: 'Alerta de saúde criado' },
  'health.alert_validated': { tab: T.com, balloon: 'Alertas', label: 'Alerta de saúde validado' },
  'health.alert_archived': { tab: T.com, balloon: 'Alertas', label: 'Alerta de saúde arquivado' },
  'medication.submitted': { tab: T.com, balloon: 'Alertas', label: 'Autorização de medicamento enviada' },
  'medication.cancelled': { tab: T.com, balloon: 'Alertas', label: 'Autorização de medicamento cancelada' },
  'medication.administered': { tab: T.com, balloon: 'Alertas', label: 'Medicamento administrado' },
  'library.book_created': { tab: T.com, balloon: 'Biblioteca', label: 'Livro cadastrado' },
  'library.book_updated': { tab: T.com, balloon: 'Biblioteca', label: 'Livro alterado' },
  'library.loan_created': { tab: T.com, balloon: 'Biblioteca', label: 'Empréstimo registrado' },
  'library.loan_returned': { tab: T.com, balloon: 'Biblioteca', label: 'Devolução registrada' },

  'consent.created': { tab: T.adm, balloon: 'Autorizações', label: 'Autorização criada' },
  'consent.answered': { tab: T.adm, balloon: 'Autorizações', label: 'Autorização respondida' },
  'consent.closed': { tab: T.adm, balloon: 'Autorizações', label: 'Autorização encerrada' },
  'consent.change_requested': { tab: T.adm, balloon: 'Autorizações', label: 'Correção de resposta solicitada' },
  'consent.change_confirmed': { tab: T.adm, balloon: 'Autorizações', label: 'Correção de resposta confirmada pelo responsável' },
  'consent.change_declined': { tab: T.adm, balloon: 'Autorizações', label: 'Correção de resposta recusada pelo responsável' },
  'consent.deleted': { tab: T.adm, balloon: 'Autorizações', label: 'Autorização excluída' },
  'consent.exported': { tab: T.adm, balloon: 'Autorizações', label: 'Planilha de respostas baixada' },
  'incident.created': { tab: T.adm, balloon: 'Ocorrências', label: 'Ocorrência registrada' },
  'incident.released': { tab: T.adm, balloon: 'Ocorrências', label: 'Ocorrência liberada à família' },
  'auth.login': { tab: T.adm, balloon: 'Conta e acesso', label: 'Entrada no sistema' },
  'auth.login_failed': { tab: T.adm, balloon: 'Conta e acesso', label: 'Tentativa de entrada recusada' },
  'auth.password_set': { tab: T.adm, balloon: 'Conta e acesso', label: 'Senha definida' },

  'settings.theme_updated': { tab: T.ger, balloon: 'Aparência', label: 'Aparência alterada' },
  'settings.brand_updated': { tab: T.ger, balloon: 'Logotipo', label: 'Logotipo ou ícone alterado' },
  'settings.brand_removed': { tab: T.ger, balloon: 'Logotipo', label: 'Logotipo ou ícone removido' },
  'settings.two_factor_policy_updated': { tab: T.ger, balloon: 'Segurança', label: 'Política de 2FA alterada' },
  'user.access_recovered': { tab: T.ger, balloon: 'Segurança', label: 'Acesso recuperado pelo servidor' },
  'settings.library_updated': { tab: T.ger, balloon: 'Biblioteca', label: 'Regras da biblioteca alteradas' },
  'user.two_factor_reset': { tab: T.ger, balloon: 'Segurança', label: '2FA removido de uma conta' },
  'settings.attendance_updated': { tab: T.ger, balloon: 'Aviso de ausência', label: 'Aviso de ausência configurado' },
  'environment.updated': { tab: T.ger, balloon: 'Ambientes', label: 'Ambiente alterado' },
  'student.created': { tab: T.ger, balloon: 'Alunos', label: 'Aluno cadastrado' },
  'student.updated': { tab: T.ger, balloon: 'Alunos', label: 'Aluno alterado' },
  'student.enrolled': { tab: T.ger, balloon: 'Alunos', label: 'Aluno matriculado em turma' },
  'student.deleted': { tab: T.ger, balloon: 'Alunos', label: 'Aluno excluído' },
  'import.completed': { tab: T.ger, balloon: 'Importar', label: 'Planilha importada' },
  'students.imported': { tab: T.ger, balloon: 'Importar', label: 'Alunos importados' },
  'data.exported': { tab: T.ger, balloon: 'Alunos', label: 'Dados do titular exportados' },
  'guardian.linked': { tab: T.ger, balloon: 'Alunos', label: 'Responsável vinculado' },
  'guardian.link_updated': { tab: T.ger, balloon: 'Alunos', label: 'Vínculo do responsável alterado' },
  'guardian.unlinked': { tab: T.ger, balloon: 'Alunos', label: 'Responsável desvinculado' },
  'guardian.access_granted': { tab: T.ger, balloon: 'Alunos', label: 'Acesso do responsável criado' },
  'class.created': { tab: T.ger, balloon: 'Turmas', label: 'Turma criada' },
  'level.created': { tab: T.ger, balloon: 'Turmas', label: 'Nível de ensino criado' },
  'shift.created': { tab: T.ger, balloon: 'Turmas', label: 'Turno criado' },
  'staff.classes_changed': { tab: T.ger, balloon: 'Equipe', label: 'Turmas da equipe alteradas' },
  'user.invited': { tab: T.ger, balloon: 'Equipe', label: 'Pessoa convidada' },
  'user.roles_changed': { tab: T.ger, balloon: 'Equipe', label: 'Perfis alterados' },
  'user.access_link_issued': { tab: T.ger, balloon: 'Equipe', label: 'Link de acesso gerado' },
  'user.access_link_emailed': { tab: T.ger, balloon: 'Equipe', label: 'Link de acesso enviado por e-mail' },
  'user.access_link_email_failed': { tab: T.ger, balloon: 'Equipe', label: 'Falha ao enviar o e-mail de acesso' },
  'bootstrap.admin_created': { tab: T.ger, balloon: 'Equipe', label: 'Administrador criado na instalação' },
};

export const AUDIT_TABS = [T.day, T.com, T.adm, T.ger, T.other] as const;

export function classifyAudit(action: string): AuditClass {
  return AUDIT_MAP[action] ?? { tab: T.other, balloon: 'Outros', label: action };
}
