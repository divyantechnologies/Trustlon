import { RequirePermission } from '@/components/AppShell';
import { ApplicationsPage } from '@/features/platform/OrganizationPages';

export const metadata = { title: 'Brand applications' };

export default function Page() {
  return (
    <RequirePermission permission="vendors:view">
      <ApplicationsPage />
    </RequirePermission>
  );
}
