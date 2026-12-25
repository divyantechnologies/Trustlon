import { RequirePermission } from '@/components/AppShell';
import { CouriersList } from '@/features/logistics/CourierPages';

export const metadata = { title: 'Courier partners' };

export default function Page() {
  return (
    <RequirePermission permission="couriers:view">
      <CouriersList />
    </RequirePermission>
  );
}
