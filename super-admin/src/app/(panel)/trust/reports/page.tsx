import { RequirePermission } from '@/components/AppShell';
import { ReportsPage } from '@/features/trust/ReportsPage';

export const metadata = { title: 'Counterfeit reports' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <ReportsPage />
    </RequirePermission>
  );
}
