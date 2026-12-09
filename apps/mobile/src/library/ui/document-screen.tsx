import { EmptyState } from "@/shared/ui/empty-state";

export function DocumentScreen({ id }: { id: string }) {
  return <EmptyState message={`The document "${id}" has no pages yet.`} />;
}
