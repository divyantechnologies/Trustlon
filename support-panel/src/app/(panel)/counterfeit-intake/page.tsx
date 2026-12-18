import { RequirePermission } from '@/components/AppShell';
import { CounterfeitIntake } from '@/features/trust/CounterfeitIntake';

export const metadata = { title: 'Counterfeit intake' };

export default function Page() {
  return (
    <RequirePermission permission="trust:view">
      <CounterfeitIntake />
    </RequirePermission>
  );
}
