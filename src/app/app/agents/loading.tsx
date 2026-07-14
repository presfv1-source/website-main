import { Skeleton } from "@/components/ui/skeleton";

export default function AgentsLoading() {
  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-28 rounded-lg" />
          <Skeleton className="h-4 w-48" />
        </div>
        <Skeleton className="h-9 w-28 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          "border-t-blue-400",
          "border-t-emerald-400",
          "border-t-amber-400",
          "border-t-blue-400",
          "border-t-rose-400",
          "border-t-blue-400",
        ].map((accent, i) => (
          <div
            key={i}
            className={`bg-white rounded-2xl border border-[#e8e8e8] border-t-[3px] ${accent} p-5 space-y-4 shadow-sm`}
            style={{ opacity: 1 - i * 0.05 }}
          >
            <div className="flex items-center gap-3">
              <div className="relative">
                <Skeleton className="h-12 w-12 rounded-full" />
                <div className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white ${i < 4 ? "bg-emerald-200" : "bg-gray-200"}`} />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-20" />
              </div>
              <div className="ml-auto">
                <Skeleton className="h-5 w-14 rounded-full" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 pt-1">
              {[1, 2, 3].map((j) => (
                <div key={j} className="space-y-1.5">
                  <Skeleton className="h-2.5 w-full" />
                  <Skeleton className="h-5 w-10" />
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-2 border-t border-[#f0f0f0]">
              <div className={`h-2.5 w-2.5 rounded-full ${i < 4 ? "bg-emerald-300" : "bg-gray-300"}`} />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-4 shadow-sm">
        <Skeleton className="h-5 w-44" />
        <div className="flex items-end gap-3 h-48 pt-4">
          {[60, 80, 45, 70, 55, 85].map((h, i) => (
            <div key={i} className="flex-1 flex flex-col justify-end items-center gap-2">
              <Skeleton className="w-full rounded-t-md" style={{ height: `${h}%` }} />
              <Skeleton className="h-2.5 w-12" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
