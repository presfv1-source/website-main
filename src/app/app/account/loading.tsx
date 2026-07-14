import { Skeleton } from "@/components/ui/skeleton";

export default function AccountLoading() {
  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      <div className="space-y-2">
        <Skeleton className="h-8 w-28 rounded-lg" />
        <Skeleton className="h-4 w-48" />
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 shadow-sm">
        <div className="flex items-center gap-5">
          <div className="relative">
            <Skeleton className="h-20 w-20 rounded-full" />
            <div className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-[#f0f0f0] border-2 border-white flex items-center justify-center">
              <Skeleton className="h-3.5 w-3.5 rounded bg-transparent" />
            </div>
          </div>
          <div className="space-y-2 flex-1">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-36" />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          ))}
        </div>
        <Skeleton className="h-9 w-24 rounded-lg" />
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-40" />
        </div>
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between py-3 px-4 rounded-xl border border-[#f0f0f0]">
              <div className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-xl" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
              <Skeleton className="h-6 w-10 rounded-full" />
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#e8e8e8] p-6 space-y-6 shadow-sm">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded" />
          <Skeleton className="h-5 w-24" />
        </div>
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between py-3 px-4 rounded-xl border border-[#f0f0f0]">
              <div className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-xl" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-40" />
                </div>
              </div>
              <Skeleton className="h-8 w-20 rounded-lg" />
            </div>
          ))}
        </div>
      </div>

      <div className="pt-4 border-t border-[#f0f0f0]">
        <Skeleton className="h-9 w-24 rounded-lg" />
      </div>
    </div>
  );
}
