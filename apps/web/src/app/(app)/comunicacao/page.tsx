import type { Metadata } from 'next';
import { GroupPage } from '@/components/group-page.tsx';

export const metadata: Metadata = { title: 'Comunicação' };

export default function Page() {
  return <GroupPage keyName="com" />;
}
