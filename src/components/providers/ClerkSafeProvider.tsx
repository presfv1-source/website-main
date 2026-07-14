"use client";

import { createContext, useContext, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";

interface ClerkSafeContextType {
  user: any;
  signOut: (opts?: { redirectUrl?: string }) => Promise<void>;
  isClerkAvailable: boolean;
}

const ClerkSafeContext = createContext<ClerkSafeContextType>({
  user: null,
  signOut: async () => {},
  isClerkAvailable: false,
});

export function ClerkSafeProvider({
  children,
  clerkAvailable,
}: {
  children: React.ReactNode;
  clerkAvailable: boolean;
}) {
  if (clerkAvailable) {
    return <ClerkActiveProvider>{children}</ClerkActiveProvider>;
  }
  return <ClerkFallbackProvider>{children}</ClerkFallbackProvider>;
}

function ClerkActiveProvider({ children }: { children: React.ReactNode }) {
  const clerk = useClerk();
  return (
    <ClerkSafeContext.Provider
      value={{ user: clerk.user, signOut: clerk.signOut, isClerkAvailable: true }}
    >
      {children}
    </ClerkSafeContext.Provider>
  );
}

function ClerkFallbackProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const signOut = useCallback(
    async (opts?: { redirectUrl?: string }) => {
      router.push(opts?.redirectUrl ?? "/login");
    },
    [router]
  );

  return (
    <ClerkSafeContext.Provider
      value={{ user: null, signOut, isClerkAvailable: false }}
    >
      {children}
    </ClerkSafeContext.Provider>
  );
}

export function useClerkSafe() {
  return useContext(ClerkSafeContext);
}
