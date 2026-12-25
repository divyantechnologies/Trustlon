import { RequirePermission } from '@/components/AppShell';
import { ReturnDetailPage } from '@/features/logistics/ReturnsPages';

export const metadata = { title: 'Return' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="logistics:view">
      <ReturnDetailPage id={id} />
    </RequirePermission>
  );
}
