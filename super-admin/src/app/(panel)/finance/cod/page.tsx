import { RequirePermission } from '@/components/AppShell';
import { CodPage } from '@/features/finance/FinancePages';

export const metadata = { title: 'COD Reconciliation' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <CodPage />
    </RequirePermission>
  );
}
