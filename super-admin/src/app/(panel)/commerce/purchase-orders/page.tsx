import { RequirePermission } from '@/components/AppShell';
import { PurchaseOrdersPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'All B2B purchase orders' };

export default function Page() {
  return (
    <RequirePermission permission="orders:view">
      <PurchaseOrdersPage />
    </RequirePermission>
  );
}
