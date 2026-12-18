import { RequirePermission } from '@/components/AppShell';
import { ComplianceRulesPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'Category compliance rules' };

export default function Page() {
  return (
    <RequirePermission permission="catalog:view">
      <ComplianceRulesPage />
    </RequirePermission>
  );
}
