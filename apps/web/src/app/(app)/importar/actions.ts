'use server';

import { revalidatePath } from 'next/cache';
import { csvToTable, isImportArea, readXlsx } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { ForbiddenError, ValidationError } from '@/lib/services/context.ts';
import * as I from '@/lib/services/imports.ts';

export interface ImportState {
  status: 'idle' | 'preview' | 'done' | 'error';
  errors?: string[];
  report?: I.ImportReport;
}

const MAX_BYTES = 3 * 1024 * 1024;

// Arquivos do Excel em português costumam estar em Windows-1252; tenta UTF-8 primeiro.
function decode(buf: Buffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

export async function importAction(_prev: ImportState, d: FormData): Promise<ImportState> {
  const user = await requireUser();
  const area = d.get('area');
  const file = d.get('file');
  if (!isImportArea(area)) return { status: 'error', errors: ['Escolha a área.'] };
  if (!(file instanceof File) || file.size === 0) return { status: 'error', errors: ['Escolha um arquivo de tabela (.csv ou .xlsx).'] };
  // Só arquivos de tabela: a extensão e o conteúdo precisam bater (um .xlsx é um pacote ZIP).
  const ext = /\.(csv|xlsx)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (!ext) return { status: 'error', errors: [`Envie só arquivos de tabela (.csv ou .xlsx). “${file.name}” não é uma tabela aceita.`] };
  if (file.size > MAX_BYTES) return { status: 'error', errors: ['O arquivo é grande demais (máximo 3 MB). Divida em partes.'] };
  const commit = d.get('intent') === 'commit';
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    let table: string[][];
    if (ext === 'xlsx') {
      if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return { status: 'error', errors: ['O arquivo não é uma planilha .xlsx válida.'] };
      try { table = readXlsx(bytes); } catch (e) { return { status: 'error', errors: [e instanceof Error ? e.message : 'Não foi possível ler a planilha.'] }; }
    } else {
      if (bytes.subarray(0, 2).toString('latin1') === 'PK') return { status: 'error', errors: ['Este arquivo é uma planilha .xlsx com a extensão .csv; salve com a extensão correta.'] };
      try { table = csvToTable(decode(bytes)); } catch (e) { return { status: 'error', errors: [e instanceof Error ? e.message : 'Arquivo inválido.'] }; }
    }
    const report = await I.run(user.actor, area, file.name, table, commit);
    if (commit) for (const p of ['/importar', '/alunos', '/estrutura', '/equipe', '/biblioteca', '/calendario', '/mural']) revalidatePath(p);
    return { status: commit ? 'done' : 'preview', report };
  } catch (e) {
    if (e instanceof ValidationError) return { status: 'error', errors: e.messages };
    if (e instanceof ForbiddenError) return { status: 'error', errors: [e.message] };
    console.error('Falha na importação:', e);
    return { status: 'error', errors: ['Não foi possível importar agora. Tente de novo em instantes.'] };
  }
}
