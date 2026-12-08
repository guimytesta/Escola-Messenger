import type { Metadata } from 'next';
import { GroupPage } from '@/components/group-page.tsx';

export const metadata: Metadata = { title: 'Gerenciar escola' };

export default function Page() {
  return <GroupPage keyName="ger" />;
}
