import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="min-w-0 space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-40 rounded-lg" />
          <Skeleton className="h-4 w-56 rounded-md" />
        </div>
        <div className="flex gap-1 bg-[#f5f5f5] rounded-full p-1">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-full" />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { iconBg: "bg-blue-50" },
          { iconBg: "bg-emerald-50" },
          { iconBg: "bg-amber-50" },
          { iconBg: "bg-purple-50" },
        ].map(({ iconBg }, i) => (
          <div
            key={i}
            className="bg-white rounded-2xl border border-[#f0f0f0] p-5 space-y-3"
          >
            <div className="flex items-center gap-2.5">
              <div className={`h-9 w-9 rounded-xl ${iconBg} flex items-center justify-center`}>
                <Skeleton className="h-5 w-5 rounded bg-transparent" />
              </div>
              <Skeleton className="h-3 w-20" />
            </div>
            <Skeleton className="h-9 w-28 rounded-lg" />
            <div className="flex items-end justify-between">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-6 w-16 rounded-full ml-2 shrink-0" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-4 rounded-full" />
          </div>
          <div className="flex items-end gap-2 h-52 pt-4">
            {[40, 65, 45, 80, 55, 70, 60, 90, 50, 75, 85, 45].map((h, i) => (
              <div key={i} className="flex-1 flex flex-col justify-end">
                <Skeleton className="w-full rounded-t-md" style={{ height: `${h}%` }} />
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-4 w-4 rounded-full" />
          </div>
          <div className="space-y-4 pt-2">
            {[85, 65, 45, 25].map((w, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-3 w-16 shrink-0" />
                <div className="flex-1 h-7 bg-[#f5f5f5] rounded-full overflow-hidden">
                  <Skeleton className="h-full rounded-full" style={{ width: `${w}%` }} />
                </div>
                <Skeleton className="h-3 w-10 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-3">
          <Skeleton className="h-5 w-28" />
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-start gap-3 py-2.5 relative">
              <div className="flex flex-col items-center">
                <Skeleton className="h-8 w-8 rounded-full" />
                {i < 5 && <div className="w-[2px] h-6 bg-[#f0f0f0] mt-1" />}
              </div>
              <div className="flex-1 space-y-1.5 pt-1">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-2.5 w-24" />
              </div>
            </div>
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-3">
          <Skeleton className="h-5 w-32" />
          <div className="overflow-hidden rounded-xl border border-[#f0f0f0]">
            <div className="bg-[#fafafa] px-4 py-2.5 flex gap-6">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-12" />
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-14" />
            </div>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-3 border-t border-[#f0f0f0]">
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="h-3.5 w-10" />
                <div className="flex-1 h-2.5 bg-[#f5f5f5] rounded-full overflow-hidden">
                  <Skeleton className="h-full rounded-full" style={{ width: `${70 - i * 12}%` }} />
                </div>
                <Skeleton className="h-5 w-14 rounded-full" />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4">
        <Skeleton className="h-5 w-28" />
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="flex items-center gap-4 py-3 border-b border-[#f5f5f5] last:border-0"
          >
            <Skeleton className="h-9 w-9 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-2.5 w-20" />
            </div>
            <Skeleton className="h-6 w-16 rounded-full" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
    </div>
  );
}
