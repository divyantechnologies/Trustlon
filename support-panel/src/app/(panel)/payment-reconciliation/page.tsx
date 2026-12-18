import { RequirePermission } from '@/components/AppShell';
import { PaymentReconciliationPage } from '@/features/finance/ReconciliationPage';

export const metadata = { title: 'Payment reconciliation' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <PaymentReconciliationPage />
    </RequirePermission>
  );
}
