import { RequirePermission } from '@/components/AppShell';
import { PayoutsPage } from '@/features/finance/PayoutsPage';

export const metadata = { title: 'Settlements and payouts' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <PayoutsPage />
    </RequirePermission>
  );
}
