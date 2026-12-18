import { RequirePermission } from '@/components/AppShell';
import { SigningKeysPage } from '@/features/platform/GovernancePages';

export const metadata = { title: 'Brand signing keys' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <SigningKeysPage />
    </RequirePermission>
  );
}
