import { RequirePermission } from '@/components/AppShell';
import { SelfShipDetailPage } from '@/features/logistics/SelfShipPages';

export const metadata = { title: 'Self-ship order' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="shipments:view">
      <SelfShipDetailPage id={id} />
    </RequirePermission>
  );
}
