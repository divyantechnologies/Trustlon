import { RequirePermission } from '@/components/AppShell';
import { CourierDetailPage } from '@/features/logistics/CourierPages';

export const metadata = { title: 'Courier partner' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="couriers:view">
      <CourierDetailPage id={id} />
    </RequirePermission>
  );
}
