import nodemailer from 'nodemailer';

// E-mail opcional (convites e redefinição de senha). Configurado por variáveis de ambiente do servidor da escola:
// SMTP_HOST, SMTP_PORT (587), SMTP_SECURE ("true" = TLS direto, porta 465), SMTP_USER, SMTP_PASS, SMTP_FROM.
// Sem SMTP_HOST e SMTP_FROM o recurso fica desligado e o link continua sendo entregue pela administração.
// Fora o TLS direto, o STARTTLS é exigido (a senha SMTP nunca trafega em texto puro), salvo SMTP_INSECURE=1 (rede interna/testes).
export interface MailConfig { host: string; port: number; secure: boolean; user?: string; pass?: string; from: string; insecure: boolean }

export function mailConfig(): MailConfig | null {
  const host = process.env.SMTP_HOST?.trim(), from = process.env.SMTP_FROM?.trim();
  if (!host || !from) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return {
    host, port, secure: process.env.SMTP_SECURE?.trim().toLowerCase() === 'true', from,
    user: process.env.SMTP_USER?.trim() || undefined, pass: process.env.SMTP_PASS || undefined,
    insecure: process.env.SMTP_INSECURE?.trim() === '1',
  };
}
export const mailEnabled = () => mailConfig() !== null;

export async function sendMail(msg: { to: string; subject: string; text: string; html?: string }): Promise<void> {
  const c = mailConfig();
  if (!c) throw new Error('E-mail não configurado.');
  const transport = nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.secure, requireTLS: !c.secure && !c.insecure, ignoreTLS: c.insecure && !c.secure,
    auth: c.user ? { user: c.user, pass: c.pass ?? '' } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try { await transport.sendMail({ from: c.from, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html }); }
  finally { transport.close(); }
}
