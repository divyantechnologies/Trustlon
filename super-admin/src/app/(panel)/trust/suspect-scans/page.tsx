import { RequirePermission } from '@/components/AppShell';
import { SuspectScansPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'Suspect-scan alerts' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <SuspectScansPage />
    </RequirePermission>
  );
}
