import type { ReactNode } from "react";
import { RoleGuard } from "@/components/auth/RoleGuard";

export const metadata = {
  title: "Merchant Hub",
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <RoleGuard
      allowedRoles={["admin", "manager", "cashier", "kitchen"]}
      portalName="Merchant Hub"
    >
      {children}
    </RoleGuard>
  );
}
