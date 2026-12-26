import { AuthUIProvider } from "@daveyplate/better-auth-ui";
import { authClient } from "@/auth/client";
import { useNavigate, NavLink } from "react-router-dom";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();

  return (
    <AuthUIProvider
      authClient={authClient}
      navigate={void navigate}
      credentials={false}
      localization={{ UPDATED_SUCCESSFULLY: "updated" }}
      genericOAuth={{
        providers: [{ provider: "authentik", name: "authentik" }],
      }}
      Link={
        NavLink as unknown as React.FC<{
          href: string;
          className?: string;
          children: React.ReactNode;
        }>
      }
    >
      {children}
    </AuthUIProvider>
  );
}
