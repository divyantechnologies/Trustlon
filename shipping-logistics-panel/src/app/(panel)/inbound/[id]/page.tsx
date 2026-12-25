import { RequirePermission } from '@/components/AppShell';
import { InboundDetailPage } from '@/features/logistics/InboundPages';

export const metadata = { title: 'Inbound receipt' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="logistics:view">
      <InboundDetailPage id={id} />
    </RequirePermission>
  );
}
