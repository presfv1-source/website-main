"use client";

import { useEffect, useRef } from "react";

export function useLivePoll(
  fn: () => void | Promise<void>,
  intervalMs: number,
  enabled: boolean = true,
  resetKey: string | number | null = null,
) {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setInterval> | null = null;
    const run = () => {
      try {
        void fnRef.current();
      } catch {}
    };

    const start = () => {
      if (timer != null) return;
      timer = setInterval(run, intervalMs);
    };
    const stop = () => {
      if (timer != null) {
        clearInterval(timer);
        timer = null;
      }
    };

    const handleVisibility = () => {
      if (typeof document === "undefined") return;
      if (document.hidden) {
        stop();
      } else {
        run();
        start();
      }
    };
    const handleOnline = () => {
      run();
      start();
    };
    const handleOffline = () => {
      stop();
    };

    if (typeof document === "undefined" || !document.hidden) {
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        start();
      }
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
    }

    return () => {
      stop();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      }
    };
  }, [intervalMs, enabled, resetKey]);
}
