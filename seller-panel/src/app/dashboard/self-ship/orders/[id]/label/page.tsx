import { LabelView } from '@/components/self-ship/LabelView';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LabelView id={id} />;
}
