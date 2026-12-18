import { RequirePermission } from '@/components/AppShell';
import { CodRemittancePage } from '@/features/finance/CodRemittancePage';

export const metadata = { title: 'COD remittance' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <CodRemittancePage />
    </RequirePermission>
  );
}
