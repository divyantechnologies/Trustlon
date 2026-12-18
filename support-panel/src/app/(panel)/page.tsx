import { RequirePermission } from '@/components/AppShell';
import { Overview } from '@/features/support/Overview';

export const metadata = { title: 'Overview' };

export default function Page() {
  return (
    <RequirePermission permission="customers:view">
      <Overview />
    </RequirePermission>
  );
}
