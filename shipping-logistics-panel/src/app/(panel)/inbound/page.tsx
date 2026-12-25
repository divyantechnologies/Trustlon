import { RequirePermission } from '@/components/AppShell';
import { InboundList } from '@/features/logistics/InboundPages';

export const metadata = { title: 'Inbound' };

export default function Page() {
  return (
    <RequirePermission permission="logistics:view">
      <InboundList />
    </RequirePermission>
  );
}
