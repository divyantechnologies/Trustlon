import { RequirePermission } from '@/components/AppShell';
import { BulkPage } from '@/features/catalog/BulkPage';

export const metadata = { title: 'Bulk Import / Export' };

export default function Page() {
  return (
    <RequirePermission permission="products:view">
      <BulkPage />
    </RequirePermission>
  );
}
