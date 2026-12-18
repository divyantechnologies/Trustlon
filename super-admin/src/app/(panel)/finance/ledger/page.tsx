import { RequirePermission } from '@/components/AppShell';
import { LedgerPage } from '@/features/finance/FinancePages';

export const metadata = { title: 'Split-Payment Ledger & Payouts' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <LedgerPage />
    </RequirePermission>
  );
}
