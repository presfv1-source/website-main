"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { SignUp } from "@clerk/nextjs";
import { CheckCircle2 } from "lucide-react";

export function SignUpClient() {
  const searchParams = useSearchParams();
  const planParam = searchParams.get("plan");
  const checkoutStatus = searchParams.get("checkout");
  const cameFromCheckout = checkoutStatus === "success";

  useEffect(() => {
    if (planParam && (planParam === "pro" || planParam === "pro")) {
      try {
        sessionStorage.setItem("lh_signup_plan", planParam);
      } catch {}
    }
    if (cameFromCheckout) {
      try {
        sessionStorage.setItem("lh_checkout_success", "true");
      } catch {}
    }
  }, [planParam, cameFromCheckout]);

  // After Stripe checkout, send the new account straight into onboarding.
  // Otherwise, send them to choose-plan (which gates on subscription).
  const redirectUrl = cameFromCheckout
    ? "/app/onboarding"
    : planParam
      ? `/app/choose-plan?plan=${planParam}`
      : "/app/choose-plan";

  return (
    <>
      {cameFromCheckout && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
          <div>
            <p className="font-semibold">Payment received — welcome aboard.</p>
            <p className="mt-0.5 text-emerald-800/80">
              Create your account below to finish setting up your brokerage.
            </p>
          </div>
        </div>
      )}
      <SignUp
        path="/signup"
        routing="path"
        fallbackRedirectUrl={redirectUrl}
        forceRedirectUrl={redirectUrl}
        signInUrl="/login"
        appearance={{
          elements: {
            rootBox: "w-full",
            card: "shadow-xl rounded-2xl border border-slate-200 p-6 bg-white",
            headerTitle: "font-display font-bold text-2xl text-slate-900",
            headerSubtitle: "font-sans text-slate-500",
            socialButtonsBlockButton: "rounded-xl border border-slate-200 bg-white font-sans text-slate-700 hover:bg-slate-50 shadow-sm",
            formFieldLabel: "text-slate-700",
            formFieldInput: "rounded-xl border-slate-200 bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-slate-400",
            formButtonPrimary: "rounded-xl bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 font-sans font-semibold shadow-lg shadow-blue-500/15",
            footerActionLink: "text-blue-600 font-sans",
            footerActionText: "text-slate-500",
            dividerLine: "bg-slate-200",
            dividerText: "text-slate-400",
            identityPreviewEditButton: "text-blue-600",
            formFieldAction: "text-blue-600",
            otpCodeFieldInput: "border-slate-200 bg-white text-slate-900",
            alternativeMethodsBlockButton: "border-slate-200 text-slate-600",
          },
          variables: {
            colorPrimary: "#2563eb",
            colorText: "#0f172a",
            colorTextSecondary: "#64748b",
            colorBackground: "#ffffff",
            colorInputBackground: "#ffffff",
            colorInputText: "#0f172a",
          },
        }}
      />
    </>
  );
}
