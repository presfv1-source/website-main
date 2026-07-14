"use client";

import { Sun, Moon } from "lucide-react";
import { useTheme } from "@/components/providers/ThemeProvider";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <button
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      className="h-9 w-9 rounded-xl flex items-center justify-center hover:bg-[#f5f5f5] transition-colors"
      aria-label="Toggle theme"
    >
      {resolvedTheme === "dark" ? (
        <Sun className="h-[18px] w-[18px] text-[#808090]" />
      ) : (
        <Moon className="h-[18px] w-[18px] text-[#666]" />
      )}
    </button>
  );
}
