import { RequirePermission } from '@/components/AppShell';
import { LabelVendorsPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'Label vendors' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <LabelVendorsPage />
    </RequirePermission>
  );
}
