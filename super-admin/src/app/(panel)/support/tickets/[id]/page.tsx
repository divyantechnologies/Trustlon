import { RequirePermission } from '@/components/AppShell';
import { TicketDetailPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'Ticket' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="customers:view">
      <TicketDetailPage id={id} />
    </RequirePermission>
  );
}
