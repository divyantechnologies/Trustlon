import { RequirePermission } from '@/components/AppShell';
import { TicketsPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'All tickets' };

export default function Page() {
  return (
    <RequirePermission permission="customers:view">
      <TicketsPage />
    </RequirePermission>
  );
}
