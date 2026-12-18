import { RequirePermission } from '@/components/AppShell';
import { RecallsPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'Recalls oversight' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <RecallsPage />
    </RequirePermission>
  );
}
