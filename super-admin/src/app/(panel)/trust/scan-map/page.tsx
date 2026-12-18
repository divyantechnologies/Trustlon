import { RequirePermission } from '@/components/AppShell';
import { ScanMapPage } from '@/features/platform/OperationsPages';

export const metadata = { title: 'Scan map' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <ScanMapPage />
    </RequirePermission>
  );
}
