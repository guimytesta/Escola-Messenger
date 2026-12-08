// Barra das respostas: verde = autoriza, coral = não autoriza, cinza = ainda sem resposta.
// SVG (a política de segurança não aceita estilo inline); a largura vai em atributos.
export function AnswerBar({ yes, no, pending }: { yes: number; no: number; pending: number }) {
  const total = yes + no + pending;
  if (total === 0) return null;
  const w = (n: number) => (n / total) * 100;
  return (
    <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="my-2 h-3 w-full overflow-hidden rounded-full" role="img"
      aria-label={`${yes} autorizam, ${no} não autorizam, ${pending} sem resposta, de ${total}`}>
      <rect width="100" height="4" className="fill-line" />
      <rect x="0" width={w(yes)} height="4" className="fill-mint" />
      <rect x={w(yes)} width={w(no)} height="4" className="fill-coral" />
      <rect x={w(yes) + w(no)} width={w(pending)} height="4" className="fill-muted opacity-40" />
    </svg>
  );
}

// Cores das opções (classes do tema; sem estilo inline por causa da CSP).
export const POLL_FILL = ['fill-sky', 'fill-sun', 'fill-lilac', 'fill-mint', 'fill-coral', 'fill-tang', 'fill-sky', 'fill-sun'] as const;
export const POLL_BG = ['bg-sky', 'bg-sun', 'bg-lilac', 'bg-mint', 'bg-coral', 'bg-tang', 'bg-sky', 'bg-sun'] as const;

// Barra da enquete: um trecho colorido por opção e cinza para quem ainda não respondeu.
export function PollBar({ choices, pending }: { choices: { label: string; n: number }[]; pending: number }) {
  const total = choices.reduce((a, c) => a + c.n, 0) + pending;
  if (total === 0) return null;
  let x = 0;
  const segs = choices.map((c, i) => { const w = (c.n / total) * 100; const seg = { x, w, i }; x += w; return seg; });
  return (
    <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="my-2 h-3 w-full overflow-hidden rounded-full" role="img"
      aria-label={`${choices.map((c) => `${c.n} escolheram ${c.label}`).join(', ')}, ${pending} sem resposta, de ${total}`}>
      <rect width="100" height="4" className="fill-line" />
      {segs.map((g) => <rect key={g.i} x={g.x} width={g.w} height="4" className={POLL_FILL[g.i]} />)}
      <rect x={x} width={(pending / total) * 100} height="4" className="fill-muted opacity-40" />
    </svg>
  );
}
