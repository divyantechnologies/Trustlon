import { RequirePermission } from '@/components/AppShell';
import { GstPage } from '@/features/finance/FinancePages';

export const metadata = { title: 'Tax & GST Reports' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <GstPage />
    </RequirePermission>
  );
}
