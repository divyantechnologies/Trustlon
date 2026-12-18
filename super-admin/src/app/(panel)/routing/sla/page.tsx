import { RequirePermission } from '@/components/AppShell';
import { RoutingSettings } from '@/features/settings/RoutingSettings';

export const metadata = { title: 'Order SLA & Fallback Rules' };

export default function Page() {
  return (
    <RequirePermission permission="settings:view">
      <RoutingSettings section="sla" />
    </RequirePermission>
  );
}
