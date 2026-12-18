import { RequirePermission } from '@/components/AppShell';
import { RoutingSettings } from '@/features/settings/RoutingSettings';

export const metadata = { title: 'Delivery Radius & Fee Slabs' };

export default function Page() {
  return (
    <RequirePermission permission="settings:view">
      <RoutingSettings section="delivery" />
    </RequirePermission>
  );
}
