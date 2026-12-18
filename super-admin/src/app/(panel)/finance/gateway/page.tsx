import { RequirePermission } from '@/components/AppShell';
import { GatewayReconciliationPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'Gateway reconciliation' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <GatewayReconciliationPage />
    </RequirePermission>
  );
}
