import { redirect } from 'next/navigation';

// O logotipo e o ícone agora ficam em Aparência.
export default function BrandPage() {
  redirect('/admin/tema');
}
