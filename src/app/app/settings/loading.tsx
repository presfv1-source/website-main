import { Skeleton } from "@/components/ui/skeleton";

export default function SettingsLoading() {
  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      <div className="space-y-2">
        <Skeleton className="h-8 w-28 rounded-lg" />
        <Skeleton className="h-4 w-56" />
      </div>

      <div className="flex gap-6">
        <div className="hidden md:block w-56 space-y-1 shrink-0">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg ${i === 1 ? "bg-[#f5f5f5]" : ""}`}>
              <Skeleton className="h-4 w-4 rounded" />
              <Skeleton className="h-3.5 w-20" />
              {i === 1 && <div className="ml-auto w-[3px] h-5 rounded-full bg-blue-300" />}
            </div>
          ))}
        </div>

        <div className="flex-1 space-y-6">
          <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-6 shadow-sm">
            <Skeleton className="h-5 w-36" />
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                  <Skeleton className="h-3 w-40" />
                </div>
              ))}
            </div>
            <Skeleton className="h-9 w-24 rounded-lg" />
          </div>

          <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-6 shadow-sm">
            <Skeleton className="h-5 w-32" />
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center justify-between py-3 border-b border-[#f0f0f0] last:border-0">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-48" />
                  </div>
                  <Skeleton className="h-6 w-10 rounded-full" />
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-6 shadow-sm">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-8 w-20 rounded-lg" />
            </div>
            {[1, 2].map((i) => (
              <div key={i} className="rounded-xl border border-[#f0f0f0] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-28" />
                  <div className="flex gap-1.5">
                    <Skeleton className="h-7 w-7 rounded-lg" />
                    <Skeleton className="h-7 w-7 rounded-lg" />
                  </div>
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
