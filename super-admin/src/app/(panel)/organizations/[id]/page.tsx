import { RequirePermission } from '@/components/AppShell';
import { OrganizationDetailPage } from '@/features/platform/OrganizationPages';

export const metadata = { title: 'Organization' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="vendors:view">
      <OrganizationDetailPage id={id} />
    </RequirePermission>
  );
}
