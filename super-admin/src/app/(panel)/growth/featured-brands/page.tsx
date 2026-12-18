import { RequirePermission } from '@/components/AppShell';
import { FeaturedBrandsPage } from '@/features/platform/OrganizationPages';

export const metadata = { title: 'Featured brands' };

export default function Page() {
  return (
    <RequirePermission permission="marketing:view">
      <FeaturedBrandsPage />
    </RequirePermission>
  );
}
