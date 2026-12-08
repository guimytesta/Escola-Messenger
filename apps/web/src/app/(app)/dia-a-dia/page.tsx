import type { Metadata } from 'next';
import { GroupPage } from '@/components/group-page.tsx';

export const metadata: Metadata = { title: 'Dia a dia' };

export default function Page() {
  return <GroupPage keyName="dia" />;
}
