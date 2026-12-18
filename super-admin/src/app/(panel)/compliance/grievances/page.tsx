import { RequirePermission } from '@/components/AppShell';
import { GrievancesPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'Grievance officer desk' };

export default function Page() {
  return (
    <RequirePermission permission="compliance:view">
      <GrievancesPage />
    </RequirePermission>
  );
}
