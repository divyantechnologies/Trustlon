import { RequirePermission } from '@/components/AppShell';
import { OutboundDetailPage } from '@/features/logistics/OutboundPages';

export const metadata = { title: 'Pick list' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="logistics:view">
      <OutboundDetailPage id={id} />
    </RequirePermission>
  );
}
