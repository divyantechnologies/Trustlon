import { RequirePermission } from '@/components/AppShell';
import { OutboundList } from '@/features/logistics/OutboundPages';

export const metadata = { title: 'Outbound' };

export default function Page() {
  return (
    <RequirePermission permission="logistics:view">
      <OutboundList />
    </RequirePermission>
  );
}
