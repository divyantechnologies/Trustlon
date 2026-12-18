import { Badge, Card, PageHeader } from '@/components/ui';
import type { NavItem, Planned } from './nav';

/** Placeholder for a Super Admin page that is planned but not built yet. */
export function ComingSoon({ item }: { item: NavItem & { soon: Planned } }) {
  return (
    <>
      <PageHeader
        title={item.label}
        description={item.soon.purpose}
        meta={<Badge tone="info">Coming soon</Badge>}
      />
      <Card title="What this page will do">
        <ul className="list-disc space-y-1.5 ps-5 text-slate-700">
          {item.soon.features.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        <p className="mt-5 border-t border-slate-100 pt-4 text-sm text-slate-500">
          This page is part of the panel design and is being built. It needs the new organization
          and permission data first.
        </p>
      </Card>
    </>
  );
}
