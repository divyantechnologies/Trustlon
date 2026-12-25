import { RequirePermission } from '@/components/AppShell';
import { SelfShipSellersPage } from '@/features/logistics/SelfShipPages';

export const metadata = { title: 'Self-ship seller performance' };

export default function Page() {
  return (
    <RequirePermission permission="shipments:view">
      <SelfShipSellersPage />
    </RequirePermission>
  );
}
