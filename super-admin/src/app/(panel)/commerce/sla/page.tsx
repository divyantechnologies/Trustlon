import { RequirePermission } from '@/components/AppShell';
import { SlaPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'SLA breaches' };

export default function Page() {
  return (
    <RequirePermission permission="orders:view">
      <SlaPage />
    </RequirePermission>
  );
}
