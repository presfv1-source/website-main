import { Skeleton } from "@/components/ui/skeleton";

export default function RoutingLoading() {
  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="space-y-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-4 shadow-sm">
        <Skeleton className="h-5 w-32" />
        <div className="grid sm:grid-cols-3 gap-4">
          {[
            { selected: true, accent: "border-blue-400" },
            { selected: false, accent: "border-[#e8e8e8]" },
            { selected: false, accent: "border-[#e8e8e8]" },
          ].map(({ selected, accent }, i) => (
            <div
              key={i}
              className={`rounded-xl border-2 ${accent} p-4 space-y-2 ${selected ? "bg-blue-50/30" : ""}`}
            >
              <div className="flex items-center gap-2">
                <div className={`h-5 w-5 rounded-full ${selected ? "bg-blue-200" : "bg-[#e8e8e8]"}`} />
                <Skeleton className="h-4 w-24" />
              </div>
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-8 w-20 rounded-lg" />
        </div>
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="flex items-center gap-4 py-3 border-b border-[#f0f0f0] last:border-0"
          >
            <Skeleton className="h-5 w-5 rounded" />
            <Skeleton className="h-8 w-8 rounded-full" />
            <div className="flex-1 space-y-1">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-20" />
            </div>
            <Skeleton className="h-8 w-20 rounded-lg" />
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-4 shadow-sm">
        <Skeleton className="h-5 w-36" />
        <div className="flex items-center justify-center gap-4 py-6">
          <div className="flex flex-col items-center gap-2">
            <Skeleton className="h-12 w-12 rounded-xl" />
            <Skeleton className="h-3 w-12" />
          </div>
          <div className="flex items-center gap-1">
            {[1, 2, 3].map((j) => (
              <div key={j} className="h-[2px] w-4 bg-[#e0e0e0] rounded-full" />
            ))}
          </div>
          <div className="flex flex-col items-center gap-2">
            <Skeleton className="h-12 w-12 rounded-xl" />
            <Skeleton className="h-3 w-12" />
          </div>
          <div className="flex items-center gap-1">
            {[1, 2, 3].map((j) => (
              <div key={j} className="h-[2px] w-4 bg-[#e0e0e0] rounded-full" />
            ))}
          </div>
          <div className="flex flex-col items-center gap-2">
            <Skeleton className="h-12 w-12 rounded-xl" />
            <Skeleton className="h-3 w-12" />
          </div>
        </div>
      </div>
    </div>
  );
}
