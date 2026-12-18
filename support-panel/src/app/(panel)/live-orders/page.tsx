import { RequirePermission } from '@/components/AppShell';
import { LiveOrders } from '@/features/support/LiveOrders';

export const metadata = { title: 'Live orders' };

export default function Page() {
  return (
    <RequirePermission permission="orders:view">
      <LiveOrders />
    </RequirePermission>
  );
}
