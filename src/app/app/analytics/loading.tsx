import { Skeleton } from "@/components/ui/skeleton";

export default function AnalyticsLoading() {
  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-32 rounded-lg" />
          <Skeleton className="h-4 w-48" />
        </div>
        <div className="flex gap-1 bg-[#f5f5f5] rounded-full p-1">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-8 w-20 rounded-full" />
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
            <Skeleton className="h-9 w-24 rounded-lg" />
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4 ">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-4 rounded-full" />
          </div>
          <div className="flex items-end gap-1.5 h-64 pt-4">
            {[50, 30, 70, 45, 85, 60, 40, 75, 55, 90, 65, 35].map((h, i) => (
              <div key={i} className="flex-1 flex flex-col justify-end">
                <Skeleton className="w-full rounded-t-md" style={{ height: `${h}%` }} />
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4 ">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-4 rounded-full" />
          </div>
          <div className="h-64 flex items-end gap-1.5 pt-4">
            {[60, 75, 45, 80, 55, 70, 85, 50, 65, 40, 90, 55].map((h, i) => (
              <div key={i} className="flex-1 flex flex-col justify-end">
                <Skeleton className="w-full rounded-t-md" style={{ height: `${h}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4 ">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-4 rounded-full" />
          </div>
          <div className="flex items-center justify-center py-4">
            <div className="relative">
              <Skeleton className="h-48 w-48 rounded-full" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="h-28 w-28 rounded-full bg-white" />
              </div>
            </div>
          </div>
          <div className="flex justify-center gap-4">
            {[
              "bg-blue-100",
              "bg-emerald-100",
              "bg-amber-100",
            ].map((color, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <div className={`h-3 w-3 rounded-full ${color}`} />
                <Skeleton className="h-3 w-14" />
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4 ">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-4 rounded-full" />
          </div>
          <div className="h-64 flex items-end gap-1.5 pt-4">
            {[70, 50, 85, 40, 65, 55, 80, 45, 60, 75, 50, 90].map((h, i) => (
              <div key={i} className="flex-1 flex flex-col justify-end">
                <Skeleton className="w-full rounded-t-md" style={{ height: `${h}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#f0f0f0] p-6 space-y-4 ">
        <Skeleton className="h-5 w-40" />
        <div className="overflow-hidden rounded-xl border border-[#f0f0f0]">
          <div className="bg-[#fafafa] px-4 py-2.5 flex gap-6">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-20" />
          </div>
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="flex items-center gap-4 px-4 py-3 border-t border-[#f0f0f0]"
              style={{ opacity: 1 - (i - 1) * 0.08 }}
            >
              <Skeleton className="h-8 w-8 rounded-full" />
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-12" />
              <div className="flex-1 h-2.5 bg-[#f5f5f5] rounded-full overflow-hidden">
                <Skeleton className="h-full rounded-full" style={{ width: `${90 - i * 12}%` }} />
              </div>
              <Skeleton className="h-5 w-14 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
