import { z } from "zod";

/**
 * Flow status (contract section 6). Its own module so that both
 * src/schemas/flow.ts and src/schemas/recommendation.ts can import it without
 * an import cycle (flow.ts already imports recommendation.ts). Re-exported
 * from flow.ts.
 */
export const FLOW_STATUSES = ["generating", "ready", "failed"] as const;
export const flowStatusSchema = z.enum(FLOW_STATUSES);
export type FlowStatus = z.infer<typeof flowStatusSchema>;
