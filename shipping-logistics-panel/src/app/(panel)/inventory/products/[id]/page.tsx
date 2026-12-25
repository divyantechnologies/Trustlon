import { RequirePermission } from '@/components/AppShell';
import { StockProductPage } from '@/features/logistics/StockPages';

export const metadata = { title: 'Product stock' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="logistics:view">
      <StockProductPage id={id} />
    </RequirePermission>
  );
}
