import { RequirePermission } from '@/components/AppShell';
import { ApprovalsPage } from '@/features/platform/AccessPages';

export const metadata = { title: 'Approvals' };

export default function Page() {
  return (
    <RequirePermission permission="dashboard:view">
      <ApprovalsPage />
    </RequirePermission>
  );
}
