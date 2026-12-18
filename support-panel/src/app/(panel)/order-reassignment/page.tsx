import { RequirePermission } from '@/components/AppShell';
import { OrderReassignment } from '@/features/support/OrderReassignment';

export const metadata = { title: 'Order reassignment' };

export default function Page() {
  return (
    <RequirePermission permission="orders:view">
      <OrderReassignment />
    </RequirePermission>
  );
}
