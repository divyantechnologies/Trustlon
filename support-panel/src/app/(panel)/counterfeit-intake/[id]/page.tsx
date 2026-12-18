import { RequirePermission } from '@/components/AppShell';
import { CounterfeitCasePage } from '@/features/trust/CounterfeitIntake';

export const metadata = { title: 'Counterfeit case' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="trust:view">
      <CounterfeitCasePage id={id} />
    </RequirePermission>
  );
}
