import { RequirePermission } from '@/components/AppShell';
import { TicketsPage } from '@/features/support/TicketsPages';

export const metadata = { title: 'Tickets and disputes' };

export default function Page() {
  return (
    <RequirePermission permission="customers:view">
      <TicketsPage />
    </RequirePermission>
  );
}
