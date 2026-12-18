import { RequirePermission } from '@/components/AppShell';
import { RoutingSettings } from '@/features/settings/RoutingSettings';

export const metadata = { title: 'Seller Ranking Weights' };

export default function Page() {
  return (
    <RequirePermission permission="settings:view">
      <RoutingSettings section="ranking" />
    </RequirePermission>
  );
}
