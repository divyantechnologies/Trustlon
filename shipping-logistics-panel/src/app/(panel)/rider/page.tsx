import { RequirePermission } from '@/components/AppShell';
import { RiderApp } from '@/features/logistics/RiderApp';

export const metadata = { title: 'My trips' };

export default function Page() {
  return (
    <RequirePermission permission="trips:view">
      <RiderApp />
    </RequirePermission>
  );
}
