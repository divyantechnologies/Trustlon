import { RequirePermission } from '@/components/AppShell';
import { SetupPage } from '@/features/logistics/SetupPage';

export const metadata = { title: 'Warehouses and bins' };

export default function Page() {
  return (
    <RequirePermission permission="logistics:view">
      <SetupPage />
    </RequirePermission>
  );
}
