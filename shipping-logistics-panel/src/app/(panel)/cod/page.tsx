import { RequirePermission } from '@/components/AppShell';
import { CodPage } from '@/features/logistics/BadgesCodPages';

export const metadata = { title: 'COD and payments' };

export default function Page() {
  return (
    <RequirePermission permission="shipments:view">
      <CodPage />
    </RequirePermission>
  );
}
