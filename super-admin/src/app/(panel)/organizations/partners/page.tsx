import { RequirePermission } from '@/components/AppShell';
import { VendorsList } from '@/features/vendors/VendorsList';

export const metadata = { title: 'All partners' };

export default function Page() {
  return (
    <RequirePermission permission="vendors:view">
      <VendorsList scope="partners" />
    </RequirePermission>
  );
}
