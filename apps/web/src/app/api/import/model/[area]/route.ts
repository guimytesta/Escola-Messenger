import { IMPORT_AREAS, buildXlsx, isImportArea, modelTable, tableToCsv } from '@escola/core';
import { currentUser } from '@/lib/session.ts';
import { availableAreas } from '@/lib/services/imports.ts';

export const dynamic = 'force-dynamic';

// Arquivo padrão (cabeçalho + exemplo) de uma área, em CSV ou Excel. Só para quem pode importar a área; senão, 404.
export async function GET(req: Request, { params }: { params: Promise<{ area: string }> }) {
  const user = await currentUser();
  if (!user) return new Response('Não autenticado', { status: 401 });
  const { area } = await params;
  if (!isImportArea(area) || !availableAreas(user.actor).includes(area)) return new Response('Arquivo não encontrado', { status: 404 });
  const xlsx = new URL(req.url).searchParams.get('formato') === 'xlsx';
  const table = modelTable(area);
  const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
  if (xlsx) {
    return new Response(new Uint8Array(buildXlsx(IMPORT_AREAS[area].label, table, table[0]!.map(() => 24))), {
      headers: { ...headers, 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="modelo-${area}.xlsx"` },
    });
  }
  return new Response('﻿' + tableToCsv(table), {
    headers: { ...headers, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="modelo-${area}.csv"` },
  });
}
