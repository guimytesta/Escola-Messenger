import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, googleCalendarUrl, isLocationUrl, mapsUrl } from './calendar-export.ts';

const base = { id: 'e1', title: 'Passeio', startsAt: new Date('2026-12-05T11:30:00Z'), endsAt: null, allDay: false };

test('local: link do Maps é reconhecido e endereço vira busca no Maps', () => {
  assert.ok(isLocationUrl('https://maps.app.goo.gl/abc123'));
  assert.ok(!isLocationUrl('Rua das Flores, 10'));
  assert.equal(mapsUrl('https://maps.app.goo.gl/abc123'), 'https://maps.app.goo.gl/abc123');
  assert.match(mapsUrl('Rua das Flores, 10'), /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Rua%20das%20Flores%2C%2010$/);
});

test('exportação leva o local e o link do mapa para a agenda', () => {
  const ics = buildIcs({ ...base, location: 'Rua das Flores, 10', description: 'Levar lanche' }).replace(/\r\n /g, '');
  assert.match(ics, /LOCATION:Rua das Flores\\, 10/);
  assert.match(ics, /DESCRIPTION:Levar lanche\\n\\nMapa: https:\/\/www\.google\.com\/maps\/search/);
  const link = buildIcs({ ...base, location: 'https://maps.app.goo.gl/abc123' }).replace(/\r\n /g, '');
  assert.match(link, /LOCATION:https:\/\/maps\.app\.goo\.gl\/abc123/);
  assert.match(link, /DESCRIPTION:Mapa: https:\/\/maps\.app\.goo\.gl\/abc123/);
  const g = new URL(googleCalendarUrl({ ...base, location: 'Rua das Flores, 10' }));
  assert.equal(g.searchParams.get('location'), 'Rua das Flores, 10');
  assert.match(g.searchParams.get('details') ?? '', /Mapa: https:\/\/www\.google\.com\/maps/);
});
