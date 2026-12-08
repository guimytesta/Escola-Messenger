import { isLocationUrl, mapsUrl } from '@escola/core';

// Local do evento: o endereço em texto (ou só "Ver no mapa" quando foi colado um link) e o atalho para o Google Maps.
export function EventLocation({ location }: { location: string }) {
  const url = isLocationUrl(location);
  return (
    <>
      {!url && <>{location} · </>}
      <a className="underline" href={mapsUrl(location)} target="_blank" rel="noopener noreferrer">Ver no mapa ↗</a>
    </>
  );
}
