import { Skeleton, SkeletonText } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="mx-auto max-w-[1180px] px-8 pt-12" aria-busy="true">
      <span className="sr-only" role="status">
        Loading
      </span>
      <Skeleton className="h-8 w-48" />
      <SkeletonText lines={2} className="mt-4 max-w-[62ch]" />
    </main>
  );
}
