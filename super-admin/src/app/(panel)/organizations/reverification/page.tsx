import { RequirePermission } from '@/components/AppShell';
import { ReverificationPage } from '@/features/platform/OrganizationPages';

export const metadata = { title: 'Re-verification due' };

export default function Page() {
  return (
    <RequirePermission permission="vendors:view">
      <ReverificationPage />
    </RequirePermission>
  );
}
