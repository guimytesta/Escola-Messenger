import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, eventTimes, googleCalendarUrl, icsFileName } from './calendar-export.ts';

const ev = { id: 'abc-123', title: 'Reunião de pais, 1º trimestre', description: 'Pauta; relatórios\nTrazer documento', location: 'Auditório', startsAt: new Date('2026-11-24T21:30:00Z'), endsAt: new Date('2026-11-24T23:00:00Z'), allDay: false };

test('ics: estrutura, UTC, escape de vírgula, ponto e vírgula e quebra de linha, CRLF', () => {
  const ics = buildIcs(ev, new Date('2026-11-18T12:00:00Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'));
  assert.match(ics, /UID:abc-123@escola-messenger\r\n/);
  assert.match(ics, /DTSTAMP:20261118T120000Z\r\n/);
  assert.match(ics, /DTSTART:20261124T213000Z\r\n/); assert.match(ics, /DTEND:20261124T230000Z\r\n/);
  assert.match(ics, /SUMMARY:Reunião de pais\\, 1º trimestre\r\n/);
  assert.match(ics.replace(/\r\n /g, ""), /DESCRIPTION:Pauta; relatórios\\nTrazer documento\\n\\nMapa: https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Audit%C3%B3rio\r\n/);
  assert.match(ics, /LOCATION:Auditório\r\n/);
  assert.ok(!/[^\r]\n/.test(ics), 'quebra de linha sem CR');
});

test('ics: sem término dura 1 hora; dia inteiro usa datas e fim exclusivo; vários dias', () => {
  assert.deepEqual(eventTimes({ ...ev, endsAt: null }), { start: '20261124T213000Z', end: '20261124T223000Z', allDay: false });
  const day = { ...ev, allDay: true, startsAt: new Date('2026-12-04T12:00:00Z'), endsAt: null };
  assert.deepEqual(eventTimes(day), { start: '20261204', end: '20261205', allDay: true });
  assert.match(buildIcs(day), /DTSTART;VALUE=DATE:20261204\r\nDTEND;VALUE=DATE:20261205\r\n/);
  assert.deepEqual(eventTimes({ ...day, endsAt: new Date('2026-12-06T12:00:00Z') }), { start: '20261204', end: '20261207', allDay: true });
  // fim de mês e fuso: 23:30 em São Paulo ainda é o mesmo dia
  assert.deepEqual(eventTimes({ ...day, startsAt: new Date('2026-12-31T02:30:00Z') }), { start: '20261230', end: '20261231', allDay: true });
  assert.deepEqual(eventTimes({ ...day, startsAt: new Date('2026-12-31T12:00:00Z') }), { start: '20261231', end: '20270101', allDay: true });
});

test('ics: linhas longas dobram em 75 bytes sem cortar caracteres', () => {
  const ics = buildIcs({ ...ev, description: 'ção '.repeat(60) });
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, `linha com ${Buffer.byteLength(line)} bytes`);
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('DESCRIPTION:' + 'ção '.repeat(60).trim()));
});

test('link do Google Agenda e nome do arquivo', () => {
  const u = new URL(googleCalendarUrl(ev));
  assert.equal(u.origin + u.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(u.searchParams.get('action'), 'TEMPLATE');
  assert.equal(u.searchParams.get('text'), ev.title);
  assert.equal(u.searchParams.get('dates'), '20261124T213000Z/20261124T230000Z');
  assert.equal(u.searchParams.get('location'), 'Auditório');
  assert.equal(icsFileName('Reunião de pais, 1º trimestre!'), 'Reuniao-de-pais-1-trimestre.ics');
  assert.equal(icsFileName('???'), 'evento.ics');
});
