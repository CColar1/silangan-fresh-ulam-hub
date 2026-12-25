import type { ReactNode } from "react";
import { RoleGuard } from "@/components/auth/RoleGuard";

export const metadata = {
  title: "Owner Merchant Hub",
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <RoleGuard allowedRoles={["admin"]} portalName="Owner Merchant Hub">
      {children}
    </RoleGuard>
  );
}
