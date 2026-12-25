import { RequirePermission } from '@/components/AppShell';
import { FulfilmentDetailPage } from '@/features/logistics/FulfilmentPages';

export const metadata = { title: 'Channel order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="logistics:view">
      <FulfilmentDetailPage id={id} />
    </RequirePermission>
  );
}
