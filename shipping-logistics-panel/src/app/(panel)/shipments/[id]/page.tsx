import { RequirePermission } from '@/components/AppShell';
import { ShipmentDetailPage } from '@/features/logistics/ShipmentsPages';

export const metadata = { title: 'Shipment' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="shipments:view">
      <ShipmentDetailPage id={id} />
    </RequirePermission>
  );
}
