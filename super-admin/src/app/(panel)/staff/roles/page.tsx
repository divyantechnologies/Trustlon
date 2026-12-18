import { RequirePermission } from '@/components/AppShell';
import { PlatformRolesPage } from '@/features/platform/AccessPages';

export const metadata = { title: 'Permission matrix' };

export default function Page() {
  return (
    <RequirePermission permission="staff:view">
      <PlatformRolesPage />
    </RequirePermission>
  );
}
