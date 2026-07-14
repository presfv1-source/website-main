"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

const navLinks = [
  { href: "#product", label: "Product" },
  { href: "#how-it-works", label: "How It Works" },
  { href: "#roi", label: "ROI" },
  { href: "#pricing", label: "Pricing" },
] as const;

function scrollToHash(hash: string, retries = 5) {
  if (!hash) return;
  const id = hash.replace("#", "");
  const el = document.getElementById(id);
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (retries > 0) {
    setTimeout(() => scrollToHash(hash, retries - 1), 150);
  }
}

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 10);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash;
    if (!hash) return;
    const delay = pathname === "/" ? 200 : 100;
    const timer = setTimeout(() => scrollToHash(hash), delay);
    return () => clearTimeout(timer);
  }, [pathname]);

  function handleNavClick(
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string
  ) {
    if (!href.includes("#")) return;

    const [route, hash] = href.split("#");
    const targetRoute = route || "/";

    if (pathname === targetRoute || (pathname === "/" && targetRoute === "/")) {
      e.preventDefault();
      scrollToHash(`#${hash}`);
    } else {
      e.preventDefault();
      router.push(`${targetRoute}#${hash}`);
    }
  }

  function isActive(href: string) {
    return pathname === href;
  }

  return (
    <nav
      className={`sticky top-0 z-[100] transition-all duration-300 ${scrolled ? "nav-scrolled" : ""}`}
      style={
        scrolled
          ? {
              background: "rgba(255,255,255,0.92)",
              backdropFilter: "blur(20px) saturate(1.2)",
              WebkitBackdropFilter: "blur(20px) saturate(1.2)",
              borderBottom: "1px solid #e2e8f0",
              boxShadow: "0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)",
            }
          : {
              background: "#ffffff",
              borderBottom: "1px solid #f1f5f9",
            }
      }
      aria-label="Main"
    >
      <div className="mx-auto flex h-[56px] max-w-[1100px] items-center justify-between px-4 sm:px-8">
        <Link
          href="/"
          className="group flex items-center gap-2 text-[15px] font-bold tracking-[0.01em] no-underline transition-opacity duration-200 hover:opacity-80 text-slate-900"
        >
          <div
            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 shadow-sm shadow-blue-500/20 transition-shadow duration-200 group-hover:shadow-md group-hover:shadow-blue-500/30"
            aria-hidden
          >
            <svg
              viewBox="0 0 14 14"
              fill="none"
              stroke="white"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3 w-3"
            >
              <path d="M2 7h9M7.5 3L11 7l-3.5 4" />
            </svg>
          </div>
          LeadHandler.ai
        </Link>

        <ul className="hidden md:flex list-none gap-0.5 items-center">
          {navLinks.map(({ href, label }) => (
            <li key={href}>
              <Link
                href={href}
                onClick={(e) => handleNavClick(e, href)}
                className={`relative rounded-md px-3 py-1.5 text-[13px] font-medium no-underline transition-all duration-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 ${
                  isActive(href) ? "text-slate-900 bg-slate-50" : ""
                }`}
              >
                {label}
                {isActive(href) && (
                  <span
                    className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[2px] w-4 rounded-full bg-blue-600"
                  />
                )}
              </Link>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden rounded-md px-3.5 py-1.5 text-[13px] font-medium no-underline transition-all duration-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 sm:inline-block"
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="hidden rounded-md px-3.5 py-1.5 text-[13px] font-medium no-underline transition-all duration-200 text-slate-700 hover:text-slate-900 hover:bg-slate-100 ring-1 ring-slate-200 sm:inline-block"
          >
            Sign up free
          </Link>
          <Link
            href="/book"
            className="hidden sm:inline-flex items-center rounded-lg bg-blue-600 px-4 py-[7px] text-[13px] font-semibold text-white no-underline tracking-[-0.01em] transition-all duration-200 hover:bg-blue-700 shadow-sm shadow-blue-600/20 hover:shadow-md hover:shadow-blue-500/25 hover:-translate-y-[0.5px] active:translate-y-0"
          >
            Book a Demo
          </Link>
          <Sheet>
            <SheetTrigger asChild className="md:hidden">
              <Button
                variant="ghost"
                size="icon"
                className="min-h-[40px] min-w-[40px] rounded-md text-slate-600"
              >
                <Menu className="h-[18px] w-[18px]" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="right"
              className="w-72 max-w-[calc(100vw-2rem)] pt-12 bg-white border-slate-200"
            >
              <nav className="flex flex-col gap-1" aria-label="Mobile">
                {navLinks.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={(e) => handleNavClick(e, href)}
                    className={`rounded-lg px-4 py-2.5 min-h-[44px] flex items-center text-[14px] font-medium transition-colors duration-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 ${
                      isActive(href) ? "bg-slate-50 text-slate-900" : ""
                    }`}
                  >
                    {label}
                  </Link>
                ))}
                <Link
                  href="/login"
                  className="rounded-lg px-4 py-2.5 min-h-[44px] flex items-center text-[14px] font-medium transition-colors duration-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="rounded-lg px-4 py-2.5 min-h-[44px] flex items-center text-[14px] font-medium transition-colors duration-200 text-slate-700 hover:text-slate-900 ring-1 ring-slate-200 hover:bg-slate-50"
                >
                  Sign up free
                </Link>
                <Link
                  href="/book"
                  className="rounded-lg bg-blue-600 px-4 py-2.5 min-h-[44px] flex items-center justify-center text-[14px] font-semibold text-white mt-3 shadow-sm shadow-blue-600/20 hover:bg-blue-700 transition-all duration-200"
                >
                  Book a Demo
                </Link>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </nav>
  );
}
