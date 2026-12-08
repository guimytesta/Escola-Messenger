import { and, eq, gt } from 'drizzle-orm';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { mailEnabled, sendMail } from '../mailer.ts';
import { getSchool } from '../settings.ts';
import { EMAIL, requireUuid } from './context.ts';
import type { Actor } from './context.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MIN_GAP_MS = 60_000; // no máximo um e-mail por pessoa por minuto

export type MailOutcome = { sent: true; to: string } | { sent: false; reason: 'disabled' | 'no_email' | 'too_soon' | 'failed' };

// Envia o link de primeiro acesso/redefinição à pessoa (melhor esforço; o link já foi gerado e continua válido para
// entrega manual). O e-mail traz só o nome da escola e o link; nada de aluno. O token não vai para a auditoria.
// A permissão de gerar o link já foi conferida por quem chama.
export async function emailAccessLink(actor: Actor, userId: string, link: string): Promise<MailOutcome> {
  requireUuid(userId, 'Usuário');
  if (!mailEnabled()) return { sent: false, reason: 'disabled' };
  const [u] = await db().select({ email: schema.users.email, name: schema.users.displayName }).from(schema.users).where(eq(schema.users.id, userId));
  if (!u || !EMAIL.test(u.email)) return { sent: false, reason: 'no_email' };
  const [recent] = await db().select({ id: schema.auditLog.id }).from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, 'user.access_link_emailed'), eq(schema.auditLog.entityId, userId), gt(schema.auditLog.createdAt, new Date(Date.now() - MIN_GAP_MS)))).limit(1);
  if (recent) return { sent: false, reason: 'too_soon' };
  const school = (await getSchool()).name;
  const text = [
    `Olá, ${u.name}.`, '',
    `A escola ${school} criou ou renovou o seu acesso ao aplicativo de comunicação escolar.`,
    'Para definir a sua senha, abra o link abaixo (vale por 7 dias e só pode ser usado uma vez):', '', link, '',
    'Se você não esperava este e-mail, ignore-o e avise a escola. Não encaminhe este link a ninguém.',
  ].join('\n');
  const html = `<p>Olá, ${esc(u.name)}.</p><p>A escola <strong>${esc(school)}</strong> criou ou renovou o seu acesso ao aplicativo de comunicação escolar.</p>`
    + `<p>Para definir a sua senha, abra o link abaixo (vale por 7 dias e só pode ser usado uma vez):</p><p><a href="${esc(link)}">${esc(link)}</a></p>`
    + `<p style="color:#555">Se você não esperava este e-mail, ignore-o e avise a escola. Não encaminhe este link a ninguém.</p>`;
  try {
    await sendMail({ to: u.email, subject: `${school}: defina a sua senha de acesso`, text, html });
  } catch (e) {
    console.error('Falha ao enviar e-mail de acesso:', (e as Error).message);
    await audit({ actorUserId: actor.id, action: 'user.access_link_email_failed', entityType: 'user', entityId: userId, ip: actor.ip });
    return { sent: false, reason: 'failed' };
  }
  await audit({ actorUserId: actor.id, action: 'user.access_link_emailed', entityType: 'user', entityId: userId, ip: actor.ip });
  return { sent: true, to: u.email };
}

export const outcomeMessage = (o: MailOutcome): string => {
  if (o.sent) return `E-mail enviado para ${o.to}.`;
  return ({
    disabled: '',
    no_email: ' A conta não tem e-mail válido: entregue o link manualmente.',
    too_soon: ' Um e-mail já foi enviado há menos de 1 minuto; aguarde para reenviar.',
    failed: ' Não foi possível enviar o e-mail agora: entregue o link manualmente.',
  })[o.reason];
};
