import { Skeleton } from "@/components/ui/skeleton";

export default function BillingLoading() {
  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="h-4 w-56" />
        </div>
        <div className="flex gap-1 bg-[#f5f5f5] rounded-full p-1">
          <Skeleton className="h-8 w-20 rounded-full" />
          <Skeleton className="h-8 w-20 rounded-full" />
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 rounded-xl" />
          <div className="space-y-1 flex-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-5">
        {[
          { accent: "border-t-blue-400", recommended: false },
          { accent: "border-t-blue-400", recommended: true },
          { accent: "border-t-amber-400", recommended: false },
        ].map(({ accent, recommended }, i) => (
          <div
            key={i}
            className={`bg-white rounded-2xl border ${recommended ? "border-blue-200 ring-1 ring-blue-100" : "border-[#e8e8e8]"} border-t-[3px] ${accent} p-6 space-y-6 shadow-sm relative`}
          >
            {recommended && (
              <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
            )}
            <div className="space-y-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-3 w-full" />
            </div>
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((j) => (
                <div key={j} className="flex items-center gap-2">
                  <div className="h-4 w-4 rounded-full bg-emerald-100 shrink-0" />
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </div>
            <Skeleton className={`h-10 w-full rounded-lg ${recommended ? "bg-blue-100/50" : ""}`} />
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-4 shadow-sm">
        <Skeleton className="h-5 w-40" />
        <div className="overflow-hidden rounded-xl border border-[#f0f0f0]">
          <div className="bg-[#fafafa] px-4 py-3 flex gap-6">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-16" />
          </div>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3 border-t border-[#f0f0f0]">
              <Skeleton className="h-3.5 flex-1" />
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-3.5 w-20" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
