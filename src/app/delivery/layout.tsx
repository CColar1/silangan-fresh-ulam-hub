import type { ReactNode } from "react";
import { RoleGuard } from "@/components/auth/RoleGuard";

export const metadata = {
  title: "Delivery Rider Portal",
};

export default function DeliveryLayout({ children }: { children: ReactNode }) {
  return (
    <div className="sunlight-mode min-h-screen">
      <RoleGuard allowedRoles={["rider", "admin", "manager"]} portalName="Delivery Rider Portal">
        {children}
      </RoleGuard>
    </div>
  );
}
