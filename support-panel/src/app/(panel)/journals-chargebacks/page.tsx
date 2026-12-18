import { RequirePermission } from '@/components/AppShell';
import { JournalsPage } from '@/features/finance/JournalsPage';

export const metadata = { title: 'Journals and chargebacks' };

export default function Page() {
  return (
    <RequirePermission permission="finance:view">
      <JournalsPage />
    </RequirePermission>
  );
}
