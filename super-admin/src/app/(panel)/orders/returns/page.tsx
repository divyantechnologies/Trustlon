import { RequirePermission } from '@/components/AppShell';
import { ReturnsList } from '@/features/orders/ReturnsPages';

export const metadata = { title: 'Returns & Refunds' };

export default function Page() {
  return (
    <RequirePermission permission="orders:view">
      <ReturnsList />
    </RequirePermission>
  );
}
