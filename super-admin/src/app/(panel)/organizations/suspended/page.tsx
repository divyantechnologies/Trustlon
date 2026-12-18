import { RequirePermission } from '@/components/AppShell';
import { VendorsList } from '@/features/vendors/VendorsList';

export const metadata = { title: 'Suspensions and blocklist' };

export default function Page() {
  return (
    <RequirePermission permission="vendors:view">
      <VendorsList scope="suspended" />
    </RequirePermission>
  );
}
