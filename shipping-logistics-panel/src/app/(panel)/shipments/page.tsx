import { RequirePermission } from '@/components/AppShell';
import { ShipmentsList } from '@/features/logistics/ShipmentsPages';

export const metadata = { title: 'Shipments' };

export default function Page() {
  return (
    <RequirePermission permission="shipments:view">
      <ShipmentsList />
    </RequirePermission>
  );
}
