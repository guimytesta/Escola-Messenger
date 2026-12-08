-- O local do evento aceita também o link do Google Maps (mais longo que um endereço).
ALTER TABLE calendar_events DROP CONSTRAINT IF EXISTS calendar_events_location_check;
ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_location_check
  CHECK (location IS NULL OR char_length(location) <= 500);
