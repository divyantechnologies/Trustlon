import { RequirePermission } from '@/components/AppShell';
import { DispatchPage } from '@/features/logistics/DispatchPages';

export const metadata = { title: 'Hyperlocal dispatch' };

export default function Page() {
  return (
    <RequirePermission permission="shipments:view">
      <DispatchPage />
    </RequirePermission>
  );
}
