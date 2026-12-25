import { RequirePermission } from '@/components/AppShell';
import { ManifestDetailPage } from '@/features/logistics/OutboundPages';

export const metadata = { title: 'Pickup manifest' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="shipments:view">
      <ManifestDetailPage id={id} />
    </RequirePermission>
  );
}
