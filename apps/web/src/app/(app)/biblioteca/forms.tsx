'use client';

import { useState, useTransition } from 'react';
import { createBookAction, lendAction, returnAction, searchStudentsAction } from './actions.ts';
import { useCloseDialog } from '@/components/new-dialog.tsx';
import { StudentPicker } from '@/components/student-picker.tsx';

export function NewBookForm() {
  const close = useCloseDialog();
  const [v, setV] = useState({ title: '', author: '', code: '', copies: '1' });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      start(async () => { const r = await createBookAction({ ...v, copies: Number(v.copies) }); if (!r.ok) setError(r.error); else { setV({ title: '', author: '', code: '', copies: '1' }); close(); } });
    }}>
      <label className="flex flex-col gap-1"><span className="font-medium">Título *</span><input className="field" required maxLength={200} value={v.title} onChange={set('title')} /></label>
      <label className="flex flex-col gap-1"><span className="font-medium">Autor</span><input className="field" maxLength={200} value={v.author} onChange={set('author')} /></label>
      <div className="flex gap-3">
        <label className="flex flex-1 flex-col gap-1"><span className="font-medium">Código / tombo</span><input className="field" maxLength={60} value={v.code} onChange={set('code')} /></label>
        <label className="flex w-28 flex-col gap-1"><span className="font-medium">Exemplares</span><input className="field" type="number" min={1} max={999} value={v.copies} onChange={set('copies')} /></label>
      </div>
      {error && <p role="alert" className="font-medium">{error}</p>}
      <button className="btn self-start" disabled={pending}>{pending ? 'Salvando…' : 'Cadastrar livro'}</button>
    </form>
  );
}

// Nova retirada: escolhe o livro (só os com exemplar disponível) e o aluno (busca restrita ao que a pessoa atende).
export function LendForm({ books }: { books: { id: string; title: string; available: number }[] }) {
  const close = useCloseDialog();
  const [bookId, setBookId] = useState(books[0]?.id ?? '');
  const [student, setStudent] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (books.length === 0) return <p className="mt-3">Nenhum livro com exemplar disponível no momento.</p>;
  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      if (!student) { setError('Escolha o aluno.'); return; }
      start(async () => { const r = await lendAction(bookId, student); if (!r.ok) setError(r.error); else { setStudent(''); close(); } });
    }}>
      <label className="flex flex-col gap-1"><span className="font-medium">Livro *</span>
        <select className="field" value={bookId} onChange={(e) => setBookId(e.target.value)}>
          {books.map((b) => <option key={b.id} value={b.id}>{b.title} ({b.available} disponível(is))</option>)}
        </select></label>
      <StudentPicker search={searchStudentsAction} onPick={(id) => setStudent(id)} />
      <p className="text-sm text-muted">Só com o aluno presente hoje. Prazo e limite por aluno seguem as regras da escola.</p>
      {error && <p role="alert" className="font-medium">{error}</p>}
      <button className="btn self-start" disabled={pending}>{pending ? 'Salvando…' : 'Registrar retirada'}</button>
    </form>
  );
}

export function ReturnButton({ loanId }: { loanId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span>
      <button type="button" className="btn-ghost px-3 text-sm" disabled={pending} onClick={() => start(async () => { const r = await returnAction(loanId); if (!r.ok) setError(r.error); })}>Registrar devolução</button>
      {error && <span role="alert" className="ml-2 text-sm">{error}</span>}
    </span>
  );
}
