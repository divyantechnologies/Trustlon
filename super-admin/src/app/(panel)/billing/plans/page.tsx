import { RequirePermission } from '@/components/AppShell';
import { PlansPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'Plans and subscriptions' };

export default function Page() {
  return (
    <RequirePermission permission="billing:view">
      <PlansPage />
    </RequirePermission>
  );
}
