import { RequirePermission } from '@/components/AppShell';
import { VendorsList } from '@/features/vendors/VendorsList';

export const metadata = { title: 'All brands' };

export default function Page() {
  return (
    <RequirePermission permission="vendors:view">
      <VendorsList scope="brands" />
    </RequirePermission>
  );
}
