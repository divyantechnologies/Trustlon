import { RequirePermission } from '@/components/AppShell';
import { AnalyticsPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'Analytics' };

export default function Page() {
  return (
    <RequirePermission permission="dashboard:view">
      <AnalyticsPage />
    </RequirePermission>
  );
}
