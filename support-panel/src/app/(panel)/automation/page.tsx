import { RequirePermission } from '@/components/AppShell';
import { AutomationPage } from '@/features/finance/AutomationPage';

export const metadata = { title: 'Automation' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <AutomationPage />
    </RequirePermission>
  );
}
