import { RequirePermission } from '@/components/AppShell';
import { InventoryPage } from '@/features/logistics/InventoryPage';

export const metadata = { title: 'Inventory' };

export default function Page() {
  return (
    <RequirePermission permission="logistics:view">
      <InventoryPage />
    </RequirePermission>
  );
}
