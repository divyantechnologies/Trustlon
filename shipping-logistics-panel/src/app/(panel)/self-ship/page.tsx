import { RequirePermission } from '@/components/AppShell';
import { SelfShipList } from '@/features/logistics/SelfShipPages';

export const metadata = { title: 'Self-ship orders' };

export default function Page() {
  return (
    <RequirePermission permission="shipments:view">
      <SelfShipList />
    </RequirePermission>
  );
}
