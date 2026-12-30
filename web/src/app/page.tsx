import { Suspense } from "react";
import DashboardClient from "@/components/DashboardClient";

export default function HomePage() {
  return (
    <Suspense fallback={<div className="page-scroll">Loading Chennai Urban Atlas…</div>}>
      <DashboardClient />
    </Suspense>
  );
}
