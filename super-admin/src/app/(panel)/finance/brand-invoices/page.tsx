import { RequirePermission } from '@/components/AppShell';
import { BrandInvoicesPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'Platform invoices to brands' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <BrandInvoicesPage />
    </RequirePermission>
  );
}
