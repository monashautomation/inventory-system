import { SignInCard } from "@monashautomation/ui/sign-in-card";
import { Button } from "@monashautomation/ui/button";
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AuthCard } from "@daveyplate/better-auth-ui";
import { authClient } from "@/auth/client";
import { shouldAutoSignIn } from "@/lib/autoSignIn";
import logoHorizontalDark from "@/assets/Horizontal White & Blue.svg";
import logoHorizontalLight from "@/assets/Horizontal Black & Blue.svg";

function startSignIn() {
  const back = new URLSearchParams(window.location.search).get("redirectTo");
  return authClient.signIn.oauth2({
    providerId: "authentik",
    callbackURL:
      back?.startsWith("/") && !back.startsWith("//") ? back : "/dashboard",
    errorCallbackURL: "/auth/sign-in?error=signin",
  });
}

export default function AuthPage() {
  const { pathname } = useParams();
  // On the sign-in page, start Authentik sign-in by itself: people already signed in to Monash
  // Automation go straight through, seeing "Signing you in…" rather than a login form. See
  // shouldAutoSignIn for when it doesn't (after signing out, a failed sign-in, or a recent
  // attempt); then the usual sign-in card shows.
  const [signingIn, setSigningIn] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return pathname === "sign-in" && !params.has("signedout") && !params.has("error");
  });

  useEffect(() => {
    if (pathname !== "sign-in" || !shouldAutoSignIn(window.location.search)) {
      setSigningIn(false);
      return;
    }
    void startSignIn();
  }, [pathname]);

  if (signingIn) {
    return (
      <main className="flex min-h-screen items-center justify-center p-4 md:p-6">
        <SignInCard
          appName="Inventory"
          signingIn
          action={<Button onClick={() => void startSignIn()}>Sign in with Monash Automation</Button>}
        />
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4 md:p-6">
      <div className="flex flex-col items-center gap-6 w-full max-w-sm">
        <img
          src={logoHorizontalLight}
          alt="Monash Automation"
          className="h-10 w-auto dark:hidden"
        />
        <img
          src={logoHorizontalDark}
          alt="Monash Automation"
          className="h-10 w-auto hidden dark:block"
        />
        <AuthCard pathname={pathname} socialLayout="auto" />
      </div>
    </main>
  );
}
