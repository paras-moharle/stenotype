import { SavedResult } from '@/components/student/saved-result';

export default async function ResultPage({ params }: { params: Promise<{ id: string }> }) {
  return <SavedResult dictationId={(await params).id} />;
}
