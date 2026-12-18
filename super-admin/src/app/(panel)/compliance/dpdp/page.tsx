import { RequirePermission } from '@/components/AppShell';
import { DataRequestsPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'DPDP requests' };

export default function Page() {
  return (
    <RequirePermission permission="compliance:view">
      <DataRequestsPage />
    </RequirePermission>
  );
}
