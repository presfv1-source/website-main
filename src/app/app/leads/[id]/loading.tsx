import { Skeleton } from "@/components/ui/skeleton";

export default function LeadDetailLoading() {
  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Back link + identity */}
      <div className="space-y-2">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-6 w-36 rounded-full" />
      </div>

      {/* Tabs */}
      <div className="flex gap-6 border-b border-[#eee] pb-3">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-5 w-24" />
      </div>

      {/* What's next card */}
      <Skeleton className="h-24 rounded-2xl" />

      {/* Lead snapshot */}
      <div className="rounded-2xl border border-[#eee] p-5 space-y-4">
        <Skeleton className="h-3 w-28" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="rounded-2xl border border-[#eee] p-5 space-y-3">
        <Skeleton className="h-3 w-20" />
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-28 rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}
