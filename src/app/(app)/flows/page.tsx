import type { Metadata } from "next";

import { FlowsView } from "@/features/flows/components/flows-view";

export const metadata: Metadata = { title: "Flows" };

export default function FlowsPage() {
  return <FlowsView />;
}
