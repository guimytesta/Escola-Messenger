import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { buildXlsx } from './xlsx.ts';

// Lê o ZIP gerado (sem compressão) para conferir estrutura, CRC e conteúdo.
function entries(buf: Buffer) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const crc = buf.readUInt32LE(p + 16), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString();
    assert.equal(buf.readUInt32LE(off), 0x04034b50);
    const data = buf.subarray(off + 30 + buf.readUInt16LE(off + 26), off + 30 + buf.readUInt16LE(off + 26) + size);
    assert.equal(crc32(data), crc, `CRC de ${name}`);
    out[name] = data.toString();
    p += 46 + nl;
  }
  return out;
}

test('xlsx: pacote válido, cabeçalho em negrito, texto escapado e acentos', () => {
  const buf = buildXlsx('Respostas', [['NOME DO ALUNO', 'RESPOSTA'], ['João <&> "A"', 'Autoriza'], ['Ana', '']], [30, 15]);
  const f = entries(buf);
  assert.deepEqual(Object.keys(f).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
  const sheet = f['xl/worksheets/sheet1.xml']!;
  assert.match(sheet, /<c r="A1" t="inlineStr" s="1">/);
  assert.ok(sheet.includes('João &lt;&amp;&gt; &quot;A&quot;'));
  assert.ok(sheet.includes('<c r="B3"'));
  assert.match(f['xl/workbook.xml']!, /name="Respostas"/);
});

test('xlsx: nome de aba inválido é saneado e caracteres de controle somem', () => {
  const f = entries(buildXlsx('a/b:c*?[x]'.repeat(5), [['x\u0001y']]));
  assert.ok(!/name="[^"]*[\\/?*[\]:]/.test(f['xl/workbook.xml']!));
  assert.ok(f['xl/worksheets/sheet1.xml']!.includes('>xy<'));
});
