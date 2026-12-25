import { RequirePermission } from '@/components/AppShell';
import { SelfShipGuidePage } from '@/features/logistics/SelfShipPages';

export const metadata = { title: 'How self-ship works' };

export default function Page() {
  return (
    <RequirePermission permission="shipments:view">
      <SelfShipGuidePage />
    </RequirePermission>
  );
}
