import { NextResponse } from "next/server";

import { resolvePlatform } from "@/lib/platforms";
import { ExportNotSafeError } from "@/lib/validator";
import { jsonValueSchema } from "@/schemas/flow";
import { audit } from "@/server/audit";
import { requireUser } from "@/server/auth";
import { getFlowForUser } from "@/server/flows/data";
import { exportFileName } from "@/server/flows/export";
import { ApiError, parseParams, withApi, type RouteContext } from "@/server/http";
import { logServerInfo } from "@/server/log";
import { RATE_LIMITS, enforceUserLimit } from "@/server/rate-limit";
import { idParamSchema } from "@/schemas/project";

/**
 * GET /api/flows/:id/export (Phase 3b). On success NOT the envelope: the
 * stored n8n JSON pretty-printed as an attachment. Checks: session → 10/min
 * (route `export`) → :id → owned (NOT_FOUND) → the flow's platform is live
 * and has file export (Phase 5a, D-120; else EXPORT_NOT_VALID) → ready with
 * JSON (EXPORT_NOT_VALID) → the platform's validator and export-safety check
 * on the stored JSON (D-50; EXPORT_NOT_VALID, logged by rule only) → audit
 * `flow.export`. For n8n the bytes and headers are unchanged.
 */
export const GET = withApi<{ id: string }>("flows.export", async (_request, context: RouteContext<{ id: string }>) => {
  const user = await requireUser();
  await enforceUserLimit("export", user.id, RATE_LIMITS.heavy);
  const { id } = parseParams(idParamSchema, await context.params);
  const row = await getFlowForUser(user.id, id);
  if (row === null) throw new ApiError("NOT_FOUND");
  const platform = resolvePlatform(row.platform);
  if (platform === null || !platform.export.fileAvailable) {
    logServerInfo("flows.export", { flowId: row.id, code: "EXPORT_NOT_VALID", rule: "platform" });
    throw new ApiError("EXPORT_NOT_VALID");
  }
  const fileExport = platform.export;
  if (row.status !== "ready" || row.n8n_json === null) throw new ApiError("EXPORT_NOT_VALID");
  const file = jsonValueSchema.safeParse(row.n8n_json);
  if (!file.success) throw new ApiError("EXPORT_NOT_VALID");

  const validation = platform.validate(file.data, row.setup_checklist);
  if (!validation.ok) {
    logServerInfo("flows.export", {
      flowId: row.id,
      code: "EXPORT_NOT_VALID",
      rules: validation.errors.map((error) => error.rule).join(","),
    });
    throw new ApiError("EXPORT_NOT_VALID");
  }
  try {
    platform.assertExportSafe(file.data);
  } catch (error) {
    if (!(error instanceof ExportNotSafeError)) throw error;
    logServerInfo("flows.export", { flowId: row.id, code: "EXPORT_NOT_VALID", rule: error.rule });
    throw new ApiError("EXPORT_NOT_VALID");
  }

  await audit(user.id, "flow.export", row.id);
  return new NextResponse(fileExport.serialize(file.data), {
    status: 200,
    headers: {
      "Content-Type": fileExport.contentType,
      "Content-Disposition": `attachment; filename="${exportFileName(row.name, fileExport.extension)}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
