import { AppShell } from '@/components/AppShell';
import { WarehouseProvider } from '@/features/logistics/warehouse';

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <WarehouseProvider>{children}</WarehouseProvider>
    </AppShell>
  );
}
