import { doneAnalysis, doneRecommendations, fixtureProjectId } from "@/features/analysis/fixtures";
import {
  JOB_ERROR_CODES,
  flowDetailSchema,
  flowSummarySchema,
  type FlowDetail,
  type FlowEdgeView,
  type FlowNodeView,
  type FlowSummary,
  type JobErrorCode,
  type SetupChecklist,
} from "@/features/flows/schemas";
import type { FlowExplanation, FlowSizeInfo } from "@/schemas/flow";
import {
  testRunSchema,
  testRunSummarySchema,
  type DataPreview,
  type TestRun,
  type TestRunSummary,
} from "@/schemas/test-run";
import type {
  ServiceReadiness,
  SetupGuide,
  SetupGuideSection,
  SetupGuideStep,
} from "@/schemas/services";
import { validProject } from "@/features/projects/fixtures";

/**
 * Sample Phase 3 DTOs (docs/contract.md section 6) for component tests only.
 * Every fixture is parsed with the DTO schema so a shape drift fails loudly.
 * All data is fake (example names, `YOUR_…` placeholders, no real destinations).
 * Phase 3b only swaps the data source: pages already call the real endpoints.
 */

export const flowId = (n: number) => `7d1e2f3a-6666-4f6f-8a6f-${String(n).padStart(12, "0")}`;

/** Compiler layout (contract section 8): x = 250 + 220 × column, y = 300 + 160 × row. */
const at = (column: number, row: number) => ({ x: 250 + 220 * column, y: 300 + 160 * row });

const base = "n8n-nodes-base.";

/** webhook → if → (true) slack / (false) httpRequest → merge → postgres → respondToWebhook */
export const readyNodes: FlowNodeView[] = [
  {
    key: "order_webhook",
    label: "Order webhook",
    nodeType: `${base}webhook`,
    tier: 1,
    isTrigger: true,
    params: { path: "orders", method: "POST", respond: "respondNode" },
    credential: null,
    sourceFiles: ["src/app/api/orders/route.ts"],
    notes: "Receives the same payload the app posts to /api/orders.",
    position: at(0, 0),
    inputs: 0,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "is_paid",
    label: "Is paid order",
    nodeType: `${base}if`,
    tier: 1,
    isTrigger: false,
    params: {
      conditions: [{ left: "{{ $json.status }}", op: "equals", right: "paid" }],
      combine: "and",
    },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(1, 0),
    inputs: 1,
    outputs: 2,
    outputLabels: ["true", "false"],
  },
  {
    key: "notify_team",
    label: "Notify team",
    nodeType: `${base}slack`,
    tier: 2,
    isTrigger: false,
    params: { channel: "YOUR_SLACK_CHANNEL", text: "New paid order {{ $json.id }}" },
    credential: "Slack",
    sourceFiles: ["src/app/api/orders/route.ts"],
    notes: null,
    position: at(2, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "fetch_order",
    label: "Fetch order details",
    nodeType: `${base}httpRequest`,
    tier: 2,
    isTrigger: false,
    params: { method: "GET", baseUrl: "YOUR_API_URL", path: "/orders/{{ $json.id }}", query: [] },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(2, 1),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "join",
    label: "Join branches",
    nodeType: `${base}merge`,
    tier: 1,
    isTrigger: false,
    params: { mode: "append" },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(3, 0),
    inputs: 2,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "log_order",
    label: "Log order",
    nodeType: `${base}postgres`,
    tier: 2,
    isTrigger: false,
    params: {
      operation: "insert",
      table: "order_events",
      columns: [
        { name: "order_id", value: "{{ $json.id }}" },
        { name: "paid", value: true },
        { name: "attempt", value: 1 },
      ],
    },
    credential: "Postgres",
    sourceFiles: ["src/server/orders.ts"],
    notes: null,
    position: at(4, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "reply",
    label: "Reply to caller",
    nodeType: `${base}respondToWebhook`,
    tier: 1,
    isTrigger: false,
    params: { statusCode: 200, body: [{ name: "ok", value: true }] },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(5, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
];

const edge = (from: string, output: number, to: string, input: number): FlowEdgeView => ({
  id: `${from}:${output}->${to}:${input}`,
  from,
  to,
  output,
  input,
});

export const readyEdges: FlowEdgeView[] = [
  edge("order_webhook", 0, "is_paid", 0),
  edge("is_paid", 0, "notify_team", 0),
  edge("is_paid", 1, "fetch_order", 0),
  edge("notify_team", 0, "join", 0),
  edge("fetch_order", 0, "join", 1),
  edge("join", 0, "log_order", 0),
  edge("log_order", 0, "reply", 0),
];

/** exact (contract section 8): the five fixed warning sentences, in order. */
export const ALL_WARNINGS = [
  "Review every node before you activate the workflow in n8n.",
  "n8n creates a new webhook URL on import. Copy it from the Webhook node into the service that calls it.",
  "Add authentication to each HTTP Request node in n8n if your API needs it.",
  "This flow writes data. Try it with test data before using production.",
  "This flow sends messages. Point it at a test channel or address first.",
] as const;

export const readyChecklist: SetupChecklist = {
  credentials: [
    { name: "Postgres", usedBy: ["Log order"] },
    { name: "Slack", usedBy: ["Notify team"] },
  ],
  placeholders: [
    { name: "YOUR_API_URL", usedBy: ["Fetch order details"] },
    { name: "YOUR_SLACK_CHANNEL", usedBy: ["Notify team"] },
  ],
  warnings: [...ALL_WARNINGS],
};

/** A flow that needs nothing from the user: only the always-on warning. */
export const emptyChecklist: SetupChecklist = {
  credentials: [],
  placeholders: [],
  warnings: [ALL_WARNINGS[0]],
};

/**
 * Phase 3d readiness the analysis page computes for the same services
 * (docs/design.md "Services and readiness").
 */
export const readyReadiness: ServiceReadiness = {
  level: "needs_setup",
  usesExisting: ["Postgres"],
  extraSetup: [],
  newServices: ["Slack"],
};

export const minimalReadiness: ServiceReadiness = {
  level: "ready",
  usesExisting: [],
  extraSetup: [],
  newServices: [],
};

export const webhookReadiness: ServiceReadiness = {
  level: "ready",
  usesExisting: ["Postgres"],
  extraSetup: [],
  newServices: [],
};

export const scheduleReadiness: ServiceReadiness = {
  level: "ready",
  usesExisting: [],
  extraSetup: [],
  newServices: [],
};

function flow(n: number, overrides: Partial<FlowDetail> & Pick<FlowDetail, "status">): FlowDetail {
  return flowDetailSchema.parse({
    id: flowId(n),
    recommendationId: doneRecommendations[0]!.id,
    analysisId: doneAnalysis.id,
    projectId: fixtureProjectId,
    repoFullName: validProject.repoFullName,
    name: "Notify Slack on new orders",
    description: "Posts a message to the team channel when a paid order arrives, then logs it.",
    errorCode: null,
    n8nVersion: null,
    catalogVersion: null,
    importVerified: false,
    nodes: [],
    edges: [],
    checklist: null,
    latestTestRun: null,
    createdAt: "2026-11-25T09:30:00.000Z",
    // Phase 3c (backend item 1): legacy defaults; frontend item 1 enriches these.
    category: "other",
    size: null,
    explanation: null,
    // Phase 3d (backend item B1): defaults; OC-16 enriches these.
    readiness: null,
    setupGuide: null,
    // Phase 5a (backend item B1): default.
    platform: "n8n",
    ...overrides,
  });
}

export const generatingFlow = flow(1, { status: "generating", description: null });

/** Phase 3c: computed size for the 7-node webhook → if → slack / httpRequest → merge → postgres → reply flow. */
export const readySize: FlowSizeInfo = { level: "advanced", steps: 7, services: 3, branchPoints: 1 };

/** Phase 3c: plain-language explanation built from the same flow (contract section 11 item 6). */
export const readyExplanation: FlowExplanation = {
  summary:
    "The order webhook starts this flow. It has 6 steps. It sends messages, writes data, calls an API and answers the webhook caller. Anyone who has its webhook URL can start it.",
  trigger: {
    nodeKey: "order_webhook",
    title: "Order webhook",
    text: "Starts when the app posts a new order to /orders.",
  },
  steps: [
    { position: 1, nodeKey: "is_paid", title: "Is paid order", text: "Checks whether the order was paid." },
    {
      position: 2,
      nodeKey: "notify_team",
      title: "Notify team",
      text: "Posts a short message to the team Slack channel.",
    },
    {
      position: 3,
      nodeKey: "fetch_order",
      title: "Fetch order details",
      text: "Reads the full order from your API.",
    },
    { position: 4, nodeKey: "join", title: "Join branches", text: "Merges the two branches back into one." },
    {
      position: 5,
      nodeKey: "log_order",
      title: "Log order",
      text: "Writes the order into the order_events table.",
    },
    { position: 6, nodeKey: "reply", title: "Reply to caller", text: "Answers the caller with status 200 and the fields ok." },
  ],
  effects: {
    readsData: [],
    sendsMessages: ["the team Slack channel"],
    writesData: ["the order_events table"],
    callsExternal: ["your API"],
    repliesToCaller: ["Status 200 with the fields ok"],
    publicTrigger: true,
  },
  needs: [
    { kind: "credential", label: "Postgres", detail: "Connect your Postgres account in n8n on: Log order." },
    { kind: "credential", label: "Slack", detail: "Connect your Slack account in n8n on: Notify team." },
    { kind: "placeholder", label: "YOUR_API_URL", detail: "The base URL of your API. Used by Fetch order details." },
    {
      kind: "placeholder",
      label: "YOUR_SLACK_CHANNEL",
      detail: "The channel to post to. Used by Notify team.",
    },
  ],
};

export const minimalSize: FlowSizeInfo = { level: "quick", steps: 1, services: 0, branchPoints: 0 };

/** A ready flow whose five effect lists are all empty and whose trigger is not public. */
export const minimalExplanation: FlowExplanation = {
  summary: "It starts when you run the flow by hand in n8n. It has no further steps.",
  trigger: { nodeKey: "start", title: "Start", text: "Starts when you run the flow by hand in n8n." },
  steps: [],
  effects: {
    readsData: [],
    sendsMessages: [],
    writesData: [],
    callsExternal: [],
    repliesToCaller: [],
    publicTrigger: false,
  },
  needs: [],
};

/** Phase 3c review fixes (D-77): a public webhook flow that reads data and answers the caller. */
export const webhookExplanation: FlowExplanation = {
  summary:
    "The order webhook starts this flow. It has 2 steps. It reads data and answers the webhook caller. Anyone who has its webhook URL can start it.",
  trigger: {
    nodeKey: "order_webhook",
    title: "Order webhook",
    text: "Starts when something posts an order to the webhook.",
  },
  steps: [
    { position: 1, nodeKey: "read_orders", title: "Read orders", text: "Reads the orders table." },
    { position: 2, nodeKey: "reply_200", title: "Reply 200", text: "Answers the caller with status 200 and the fields ok." },
  ],
  effects: {
    readsData: ["Postgres table orders"],
    sendsMessages: [],
    writesData: [],
    callsExternal: [],
    repliesToCaller: ["Status 200 with the fields ok"],
    publicTrigger: true,
  },
  needs: [],
};

const webhookNodes: FlowNodeView[] = [
  {
    key: "order_webhook",
    label: "Order webhook",
    nodeType: `${base}webhook`,
    tier: 1,
    isTrigger: true,
    params: { path: "orders", method: "POST", respond: "respondNode" },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(0, 0),
    inputs: 0,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "read_orders",
    label: "Read orders",
    nodeType: `${base}postgres`,
    tier: 2,
    isTrigger: false,
    params: { operation: "select", table: "orders" },
    credential: "Postgres",
    sourceFiles: [],
    notes: null,
    position: at(1, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "reply_200",
    label: "Reply 200",
    nodeType: `${base}respondToWebhook`,
    tier: 1,
    isTrigger: false,
    params: { statusCode: 200, body: [{ name: "ok", value: true }] },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(2, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
];

const ready = {
  status: "ready",
  n8nVersion: "1.74.3",
  catalogVersion: "1.74.3",
  nodes: readyNodes,
  edges: readyEdges,
  checklist: readyChecklist,
  category: "notifications",
  size: readySize,
  explanation: readyExplanation,
} as const satisfies Partial<FlowDetail>;

/** `importVerified` false: the export panel shows the "not yet verified" notice. */
export const readyFlow = flow(2, { ...ready, importVerified: false, readiness: readyReadiness });
/** `importVerified` true: no notice. */
export const verifiedFlow = flow(3, { ...ready, importVerified: true, readiness: readyReadiness });

/** A single manual trigger: no credentials, no placeholders, no parameters. */
export const minimalFlow = flow(4, {
  ...ready,
  importVerified: true,
  name: "Manual customer export",
  description: null,
  size: minimalSize,
  explanation: minimalExplanation,
  readiness: minimalReadiness,
  nodes: [
    {
      key: "start",
      label: "Start",
      nodeType: `${base}manualTrigger`,
      tier: 1,
      isTrigger: true,
      params: {},
      credential: null,
      sourceFiles: [],
      notes: null,
      position: at(0, 0),
      inputs: 0,
      outputs: 1,
      outputLabels: [""],
    },
  ],
  edges: [],
  checklist: emptyChecklist,
});

/** Phase 3c review fixes (D-77): a schedule flow with empty effect lists and no public trigger. */
export const scheduleExplanation: FlowExplanation = {
  summary: "The night schedule starts this flow. It has no further steps.",
  trigger: {
    nodeKey: "nightly",
    title: "Night schedule",
    text: "Starts when the night schedule fires.",
  },
  steps: [],
  effects: {
    readsData: [],
    sendsMessages: [],
    writesData: [],
    callsExternal: [],
    repliesToCaller: [],
    publicTrigger: false,
  },
  needs: [],
};

export const webhookFlow = flow(5, {
  status: "ready",
  n8nVersion: "1.74.3",
  catalogVersion: "1.74.3",
  name: "Reply with order count",
  description: "Reads the orders table and answers the webhook caller.",
  category: "integrations",
  size: { level: "quick", steps: 3, services: 1, branchPoints: 0 },
  explanation: webhookExplanation,
  readiness: webhookReadiness,
  nodes: webhookNodes,
  edges: [edge("order_webhook", 0, "read_orders", 0), edge("read_orders", 0, "reply_200", 0)],
  checklist: emptyChecklist,
  importVerified: true,
});

/** Phase 3d: one setup step; ids follow the builder's "<section id>:<n>" rule. */
const guideStep = (id: string, text: string, copy: string | null = null): SetupGuideStep => ({
  id,
  text,
  copy,
});

function guideSection(
  section: Omit<SetupGuideSection, "usedBy" | "evidence"> &
    Partial<Pick<SetupGuideSection, "usedBy" | "evidence">>,
): SetupGuideSection {
  return { ...section, usedBy: section.usedBy ?? [], evidence: section.evidence ?? [] };
}

/** exact (contract G5): stepCount = the total number of steps. */
function guide(sections: SetupGuideSection[]): SetupGuide {
  return {
    version: "1",
    stepCount: sections.reduce((sum, section) => sum + section.steps.length, 0),
    sections,
  };
}

/** The `import` section, shared by every guide (contract G5 item 1). */
const importSection: SetupGuideSection = guideSection({
  id: "import",
  kind: "import",
  title: "Import the file into n8n",
  service: null,
  n8nCredentialType: null,
  status: null,
  provider: null,
  intro: "Start here. The file holds the whole flow; nothing is connected yet.",
  steps: [
    guideStep("import:1", "Download the file with Review before export on the Overview tab."),
    guideStep(
      "import:2",
      "In n8n, create a new workflow, open the … menu at the top right, choose Import from File, and select the file.",
    ),
  ],
  links: [{ label: "n8n: import workflows", url: "https://docs.n8n.io/workflows/export-import/" }],
});

/** Phase 3d: a schedule flow with no credentials; ready, so only import, schedule and activate. */
export const scheduleSetupGuide: SetupGuide = guide([
  importSection,
  guideSection({
    id: "schedule",
    kind: "schedule",
    title: "Check the schedule",
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro: "This flow starts on its own at set times.",
    steps: [
      guideStep(
        "schedule:1",
        "It runs every night at 2:00. In n8n, open the workflow settings and check that the time zone is yours.",
      ),
    ],
    links: [],
  }),
  guideSection({
    id: "activate",
    kind: "activate",
    title: "Test it and turn it on",
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro: "Run it once with test data before it runs on its own.",
    steps: [
      guideStep("activate:1", "Click Execute workflow to run it once now. Check that every node shows a green check."),
      guideStep(
        "activate:2",
        "Turn the workflow on with Publish at the top of the editor (older n8n versions use an Active switch). It then runs on its own until you turn it off.",
      ),
    ],
    links: [],
  }),
]);

export const scheduleFlow = flow(6, {
  status: "ready",
  n8nVersion: "1.74.3",
  catalogVersion: "1.74.3",
  name: "Nightly check",
  description: null,
  category: "monitoring",
  size: { level: "quick", steps: 1, services: 0, branchPoints: 0 },
  explanation: scheduleExplanation,
  readiness: scheduleReadiness,
  setupGuide: scheduleSetupGuide,
  nodes: [
    {
      key: "nightly",
      label: "Night schedule",
      nodeType: `${base}scheduleTrigger`,
      tier: 1,
      isTrigger: true,
      params: { rule: "0 2 * * *" },
      credential: null,
      sourceFiles: [],
      notes: null,
      position: at(0, 0),
      inputs: 0,
      outputs: 1,
      outputLabels: [""],
    },
  ],
  edges: [],
  checklist: emptyChecklist,
  importVerified: true,
});

/**
 * Phase 3d: a ready webhook flow that needs Email (SMTP) via Resend (existing),
 * Slack (new service), Google Sheets (extra steps) and its own API, with three
 * placeholders, the webhook section and the activate section.
 */
export const guideNodes: FlowNodeView[] = [
  {
    key: "order_webhook",
    label: "Order webhook",
    nodeType: `${base}webhook`,
    tier: 1,
    isTrigger: true,
    params: { path: "orders", method: "POST", respond: "respondNode" },
    credential: null,
    sourceFiles: ["src/app/api/orders/route.ts"],
    notes: null,
    position: at(0, 0),
    inputs: 0,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "send_receipt",
    label: "Send receipt",
    nodeType: `${base}emailSend`,
    tier: 2,
    isTrigger: false,
    params: { fromEmail: "YOUR_SENDER_EMAIL", toEmail: "{{ $json.email }}", subject: "Your receipt" },
    credential: "SMTP",
    sourceFiles: ["src/server/email.ts"],
    notes: null,
    position: at(1, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "notify_team",
    label: "Notify team",
    nodeType: `${base}slack`,
    tier: 2,
    isTrigger: false,
    params: { channel: "YOUR_SLACK_CHANNEL", text: "New paid order {{ $json.id }}" },
    credential: "Slack",
    sourceFiles: [],
    notes: null,
    position: at(2, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "log_order",
    label: "Log order",
    nodeType: `${base}googleSheets`,
    tier: 2,
    isTrigger: false,
    params: { operation: "append", spreadsheetId: "YOUR_SPREADSHEET_ID" },
    credential: "Google",
    sourceFiles: [],
    notes: null,
    position: at(3, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "fetch_order",
    label: "Fetch order details",
    nodeType: `${base}httpRequest`,
    tier: 2,
    isTrigger: false,
    params: { method: "GET", baseUrl: "YOUR_API_URL", path: "/orders/{{ $json.id }}", query: [] },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(4, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
  {
    key: "reply",
    label: "Reply to caller",
    nodeType: `${base}respondToWebhook`,
    tier: 1,
    isTrigger: false,
    params: { statusCode: 200, body: [{ name: "ok", value: true }] },
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(5, 0),
    inputs: 1,
    outputs: 1,
    outputLabels: [""],
  },
];

export const guideExplanation: FlowExplanation = {
  summary:
    "The order webhook starts this flow. It has 5 steps. It sends messages, writes data, calls an API and answers the webhook caller. Anyone who has its webhook URL can start it.",
  trigger: {
    nodeKey: "order_webhook",
    title: "Order webhook",
    text: "Starts when the app posts a new order to /orders.",
  },
  steps: [
    { position: 1, nodeKey: "send_receipt", title: "Send receipt", text: "Emails the customer their receipt." },
    { position: 2, nodeKey: "notify_team", title: "Notify team", text: "Posts a short message to the team Slack channel." },
    { position: 3, nodeKey: "log_order", title: "Log order", text: "Appends the order to a Google Sheet." },
    { position: 4, nodeKey: "fetch_order", title: "Fetch order details", text: "Reads the full order from your API." },
    { position: 5, nodeKey: "reply", title: "Reply to caller", text: "Answers the caller with status 200 and the fields ok." },
  ],
  effects: {
    readsData: [],
    sendsMessages: ["the customer receipt email", "the team Slack channel"],
    writesData: ["a Google Sheet"],
    callsExternal: ["your API"],
    repliesToCaller: ["Status 200 with the fields ok"],
    publicTrigger: true,
  },
  needs: [
    { kind: "credential", label: "SMTP", detail: "Connect your Email (SMTP) account in n8n on: Send receipt." },
    { kind: "credential", label: "Slack", detail: "Connect your Slack account in n8n on: Notify team." },
    { kind: "credential", label: "Google", detail: "Connect your Google account in n8n on: Log order." },
    {
      kind: "placeholder",
      label: "YOUR_API_URL",
      detail: "The base URL of your API. Used by Fetch order details.",
    },
    {
      kind: "placeholder",
      label: "YOUR_SLACK_CHANNEL",
      detail: "The channel to post to. Used by Notify team.",
    },
    {
      kind: "placeholder",
      label: "YOUR_SPREADSHEET_ID",
      detail: "The id of your Google spreadsheet. Used by Log order.",
    },
  ],
};

export const guideReadiness: ServiceReadiness = {
  level: "needs_setup",
  usesExisting: ["SMTP"],
  extraSetup: ["Google"],
  newServices: ["Slack"],
};

export const readySetupGuide: SetupGuide = guide([
  importSection,
  guideSection({
    id: "credential:smtp",
    kind: "credential",
    title: "Connect Email (SMTP)",
    service: "SMTP",
    n8nCredentialType: "smtp",
    status: "existing",
    provider: "resend",
    intro: "Your app already uses Email (SMTP) via Resend. Reuse its existing settings; no new account needed.",
    usedBy: ["Send receipt"],
    evidence: ["resend", "RESEND_API_KEY"],
    steps: [
      guideStep(
        "credential:smtp:1",
        "In Resend, open API Keys and create a key with Sending access for n8n. A separate key is easier to revoke later.",
      ),
      guideStep(
        "credential:smtp:2",
        "In n8n, open the Send receipt node, click Credential to connect with, and choose Create new credential. If n8n asks for a type, pick SMTP.",
      ),
      guideStep("credential:smtp:3", "Set Host to smtp.resend.com.", "smtp.resend.com"),
      guideStep("credential:smtp:4", "Set Port to 465 and turn SSL/TLS on.", "465"),
    ],
    links: [
      {
        label: "n8n: SMTP credentials",
        url: "https://docs.n8n.io/integrations/builtin/credentials/sendemail/",
      },
      { label: "Resend: send with SMTP", url: "https://resend.com/docs/send-with-smtp" },
    ],
  }),
  guideSection({
    id: "credential:slackApi",
    kind: "credential",
    title: "Connect Slack",
    service: "Slack",
    n8nCredentialType: "slackApi",
    status: "new_service",
    provider: null,
    intro:
      "This flow needs Slack, which Flow Motion did not find in your app. Set it up once; n8n then uses it every time the flow runs.",
    usedBy: ["Notify team"],
    evidence: [],
    steps: [
      guideStep(
        "credential:slackApi:1",
        "Open your Slack apps page, click Create New App, choose From scratch, name it (for example n8n), and pick your workspace.",
      ),
      guideStep("credential:slackApi:2", "Open OAuth & Permissions. Under Bot Token Scopes, add chat:write.", "chat:write"),
      guideStep(
        "credential:slackApi:3",
        "Click Install to Workspace and allow. Copy the Bot User OAuth Token (it starts with xoxb).",
      ),
    ],
    links: [
      { label: "n8n: Slack credentials", url: "https://docs.n8n.io/integrations/builtin/credentials/slack/" },
      { label: "Slack: your apps", url: "https://api.slack.com/apps" },
    ],
  }),
  guideSection({
    id: "credential:googleSheetsOAuth2Api",
    kind: "credential",
    title: "Connect Google Sheets",
    service: "Google",
    n8nCredentialType: "googleSheetsOAuth2Api",
    status: "extra_setup",
    provider: null,
    intro:
      "Your app already uses Google. n8n still needs its own Google sign-in, which takes a few extra steps. You can use your app's Google Cloud project.",
    usedBy: ["Log order"],
    evidence: ["googleapis"],
    steps: [
      guideStep(
        "credential:googleSheetsOAuth2Api:1",
        "Open the Google Cloud API Library and pick a project (your app's project, or a new one for n8n).",
      ),
      guideStep(
        "credential:googleSheetsOAuth2Api:2",
        "Search for Google Sheets API and click Enable. Do the same for Google Drive API, which n8n uses to find your spreadsheets.",
        "Google Sheets API",
      ),
      guideStep(
        "credential:googleSheetsOAuth2Api:3",
        "Copy the Client ID and Client Secret from Google into the n8n credential.",
      ),
    ],
    links: [
      {
        label: "n8n: Google OAuth2",
        url: "https://docs.n8n.io/integrations/builtin/credentials/google/oauth-single-service/",
      },
      { label: "Google Cloud API Library", url: "https://console.cloud.google.com/apis/library" },
    ],
  }),
  guideSection({
    id: "own_api",
    kind: "own_api",
    title: "Connect your app's API",
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro: "This flow calls your own app. Nothing new to sign up for, but n8n must be able to reach it.",
    steps: [
      guideStep("own_api:1", "Check that your app accepts these requests: your API."),
      guideStep(
        "own_api:2",
        "If your API needs a key, open the HTTP Request node in n8n, set Authentication to Generic Credential Type, choose Header Auth, and create a credential with your API's header name and key.",
      ),
    ],
    links: [],
  }),
  guideSection({
    id: "placeholders",
    kind: "placeholders",
    title: "Replace the YOUR_ values",
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro:
      "Each YOUR_ value marks something only you know, such as an address or a channel. Open each node that uses it in n8n and replace the value.",
    steps: [
      guideStep(
        "placeholder:YOUR_API_URL",
        "The base address of your API. Use the address where your app runs, for example the domain your users open, with no slash at the end. Used by Fetch order details.",
        "YOUR_API_URL",
      ),
      guideStep(
        "placeholder:YOUR_SLACK_CHANNEL",
        "The Slack channel to post in. The channel name (for example #alerts) or its channel id. Invite the Slack app to that channel. Used by Notify team.",
        "YOUR_SLACK_CHANNEL",
      ),
      guideStep(
        "placeholder:YOUR_SPREADSHEET_ID",
        "The id of your Google spreadsheet. Open the spreadsheet: the id is the long code in its address between /d/ and /edit. Used by Log order.",
        "YOUR_SPREADSHEET_ID",
      ),
    ],
    links: [],
  }),
  guideSection({
    id: "webhook",
    kind: "webhook",
    title: "Connect the webhook",
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro: "Your app or another service starts this flow by calling its webhook URL.",
    steps: [
      guideStep("webhook:1", "Open the Order webhook node in n8n and copy its Production URL."),
      guideStep(
        "webhook:2",
        "Paste it where your app or the other service sends this event, for example a webhook setting in that service's dashboard or a setting in your app. Use the Test URL only while testing.",
      ),
      guideStep(
        "webhook:3",
        "Unless the flow is meant to be public, set Authentication in the Webhook node to Header Auth and send the same header from your app.",
      ),
    ],
    links: [],
  }),
  guideSection({
    id: "activate",
    kind: "activate",
    title: "Test it and turn it on",
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro: "Run it once with test data before it runs on its own.",
    steps: [
      guideStep(
        "activate:1",
        "Click Execute workflow, then send one test request to the Test URL. Check that every node shows a green check. Point it at a test channel, address, or table first.",
      ),
      guideStep(
        "activate:2",
        "Turn the workflow on with Publish at the top of the editor (older n8n versions use an Active switch). It then runs on its own until you turn it off.",
      ),
    ],
    links: [],
  }),
]);

/** Phase 3d: the ready webhook flow the full setup guide belongs to. */
export const guideFlow = flow(7, {
  status: "ready",
  n8nVersion: "1.74.3",
  catalogVersion: "1.74.3",
  name: "Send receipts and log orders",
  description: "Emails a receipt, tells the team, logs the order and replies to the caller.",
  importVerified: true,
  category: "customer_emails",
  size: { level: "standard", steps: 6, services: 3, branchPoints: 0 },
  explanation: guideExplanation,
  readiness: guideReadiness,
  setupGuide: readySetupGuide,
  nodes: guideNodes,
  edges: [
    edge("order_webhook", 0, "send_receipt", 0),
    edge("send_receipt", 0, "notify_team", 0),
    edge("notify_team", 0, "log_order", 0),
    edge("log_order", 0, "fetch_order", 0),
    edge("fetch_order", 0, "reply", 0),
  ],
  checklist: {
    credentials: [
      { name: "SMTP", usedBy: ["Send receipt"] },
      { name: "Slack", usedBy: ["Notify team"] },
      { name: "Google", usedBy: ["Log order"] },
    ],
    placeholders: [
      { name: "YOUR_API_URL", usedBy: ["Fetch order details"] },
      { name: "YOUR_SLACK_CHANNEL", usedBy: ["Notify team"] },
      { name: "YOUR_SPREADSHEET_ID", usedBy: ["Log order"] },
    ],
    warnings: [...ALL_WARNINGS],
  },
});

/** One `failed` flow per job error code. */
export const failedFlows = Object.fromEntries(
  JOB_ERROR_CODES.map((code, index) => [code, flow(10 + index, { status: "failed", errorCode: code })]),
) as Readonly<Record<JobErrorCode, FlowDetail>>;

function summary(detail: FlowDetail, test: TestRunSummary | null = null): FlowSummary {
  return flowSummarySchema.parse({
    id: detail.id,
    recommendationId: detail.recommendationId,
    analysisId: detail.analysisId,
    projectId: detail.projectId,
    repoFullName: detail.repoFullName,
    name: detail.name,
    status: detail.status,
    errorCode: detail.errorCode,
    createdAt: detail.createdAt,
    category: detail.category,
    size: detail.size?.level ?? null,
    testLevel: test === null ? null : test.level,
    testPassed: test === null ? null : test.passed,
    // Phase 5a (backend item B1b): default; OC-27 enriches these.
    platform: "n8n",
  });
}

/** `GET /api/flows` rows (newest first in the API; order here is illustrative). */
export const flowSummaries: FlowSummary[] = [
  summary(generatingFlow),
  summary(readyFlow),
  summary(failedFlows.GENERATION_EXHAUSTED),
];

// --- Phase 4 (D-102..D-110): test run fixtures (parsed with the DTO schema) ---

const preview = (text: string, itemCount = 1): DataPreview => ({ text, truncated: false, itemCount });

const runBase = {
  createdAt: "2026-12-04T09:00:00.000Z",
  error: null,
} as const;

/** Passing Simulated run: webhook → if → emailSend / respondToWebhook, 2 cases, full coverage. */
export const simulatedRun: TestRun = testRunSchema.parse({
  ...runBase,
  id: flowId(30),
  level: "simulated",
  passed: true,
  source: "generation",
  caseCount: 2,
  failedCaseCount: 0,
  coverage: { covered: 2, total: 2 },
  problemCount: 0,
  warningCount: 0,
  simulatorVersion: "1",
  cases: [
    {
      id: "case-1",
      name: "Sample run",
      passed: true,
      stopped: false,
      trigger: preview('{ "order_id": 1042, "paid": true }'),
      steps: [
        {
          nodeKey: "order_webhook",
          label: "Order webhook",
          nodeType: "n8n-nodes-base.webhook",
          position: 1,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview("{}"),
          output: preview('{ "order_id": 1042, "paid": true }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "is_paid",
          label: "Is paid order",
          nodeType: "n8n-nodes-base.if",
          position: 2,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: ["true"],
          input: preview('{ "order_id": 1042, "paid": true }'),
          output: preview('{ "order_id": 1042, "paid": true }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "send_receipt",
          label: "Send receipt",
          nodeType: "n8n-nodes-base.emailSend",
          position: 3,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview('{ "order_id": 1042, "paid": true }'),
          output: preview('{ "order_id": 1042, "paid": true }'),
          action: {
            kind: "send",
            text: "Would send an email to YOUR_TEAM_EMAIL",
            fields: [
              { name: "Subject", value: "Your receipt" },
              { name: "Text", value: "Thanks for your order." },
            ],
            count: 1,
          },
          problems: [],
        },
        {
          nodeKey: "reply",
          label: "Reply to caller",
          nodeType: "n8n-nodes-base.respondToWebhook",
          position: 4,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview('{ "order_id": 1042, "paid": true }'),
          output: preview('{ "ok": true }'),
          action: {
            kind: "reply",
            text: "Would answer the caller with status 200",
            fields: [{ name: "ok", value: "true" }],
            count: 1,
          },
          problems: [],
        },
      ],
    },
    {
      id: "case-2",
      name: "Is paid order: false",
      passed: true,
      stopped: false,
      trigger: preview('{ "order_id": 1043, "paid": false }'),
      steps: [
        {
          nodeKey: "order_webhook",
          label: "Order webhook",
          nodeType: "n8n-nodes-base.webhook",
          position: 1,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview("{}"),
          output: preview('{ "order_id": 1043, "paid": false }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "is_paid",
          label: "Is paid order",
          nodeType: "n8n-nodes-base.if",
          position: 2,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: ["false"],
          input: preview('{ "order_id": 1043, "paid": false }'),
          output: preview('{ "order_id": 1043, "paid": false }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "send_receipt",
          label: "Send receipt",
          nodeType: "n8n-nodes-base.emailSend",
          position: 3,
          status: "not_reached",
          itemsIn: 0,
          itemsOut: 0,
          branchesTaken: [],
          input: null,
          output: null,
          action: null,
          problems: [],
        },
        {
          nodeKey: "reply",
          label: "Reply to caller",
          nodeType: "n8n-nodes-base.respondToWebhook",
          position: 4,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview('{ "order_id": 1043, "paid": false }'),
          output: preview('{ "ok": true }'),
          action: {
            kind: "reply",
            text: "Would answer the caller with status 200",
            fields: [{ name: "ok", value: "true" }],
            count: 1,
          },
          problems: [],
        },
      ],
    },
  ],
  branches: [
    {
      nodeKey: "is_paid",
      label: "Is paid order",
      output: 0,
      outputLabel: "true",
      covered: true,
      coveredBy: ["case-1"],
      note: null,
    },
    {
      nodeKey: "is_paid",
      label: "Is paid order",
      output: 1,
      outputLabel: "false",
      covered: true,
      coveredBy: ["case-2"],
      note: null,
    },
  ],
  expectedSetup: { credentials: ["SMTP"], placeholders: ["YOUR_TEAM_EMAIL"] },
});

/**
 * Failing BUG-1 run: webhook → if → set → emailSend. S1 on the If step with the
 * webhook sentence and one S2 warning (README-EXPORTED-N8N-BUGS.md).
 */
export const bugRun: TestRun = testRunSchema.parse({
  ...runBase,
  id: flowId(31),
  level: "valid",
  passed: false,
  source: "generation",
  caseCount: 1,
  failedCaseCount: 1,
  coverage: { covered: 1, total: 2 },
  problemCount: 1,
  warningCount: 1,
  simulatorVersion: "1",
  cases: [
    {
      id: "case-1",
      name: "Sample run",
      passed: false,
      stopped: false,
      trigger: preview('{ "body": { "status": "On Reservation" } }'),
      steps: [
        {
          nodeKey: "order_webhook",
          label: "Order webhook",
          nodeType: "n8n-nodes-base.webhook",
          position: 1,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview("{}"),
          output: preview('{ "body": { "status": "On Reservation" } }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "check_reservation",
          label: "Check reservation",
          nodeType: "n8n-nodes-base.if",
          position: 2,
          status: "failed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: ["true"],
          input: preview('{ "body": { "status": "On Reservation" } }'),
          output: preview('{ "body": { "status": "On Reservation" } }'),
          action: null,
          problems: [
            {
              rule: "S1",
              severity: "error",
              text: "Reads $json.start_date but the data it receives has no such field. Webhook data is under $json.body.",
            },
            {
              rule: "S2",
              severity: "warning",
              text: "Reads body.start_date, but your app's code uses startDate.",
            },
          ],
        },
        {
          nodeKey: "set_name",
          label: "Set full name",
          nodeType: "n8n-nodes-base.set",
          position: 3,
          status: "not_reached",
          itemsIn: 0,
          itemsOut: 0,
          branchesTaken: [],
          input: null,
          output: null,
          action: null,
          problems: [],
        },
        {
          nodeKey: "email_guest",
          label: "Email guest",
          nodeType: "n8n-nodes-base.emailSend",
          position: 4,
          status: "not_reached",
          itemsIn: 0,
          itemsOut: 0,
          branchesTaken: [],
          input: null,
          output: null,
          action: null,
          problems: [],
        },
      ],
    },
  ],
  branches: [
    {
      nodeKey: "check_reservation",
      label: "Check reservation",
      output: 0,
      outputLabel: "true",
      covered: true,
      coveredBy: ["case-1"],
      note: null,
    },
    {
      nodeKey: "check_reservation",
      label: "Check reservation",
      output: 1,
      outputLabel: "false",
      covered: false,
      coveredBy: [],
      note: "No test case reached this branch.",
    },
  ],
  expectedSetup: { credentials: ["SMTP"], placeholders: ["YOUR_TEAM_EMAIL"] },
});

/** Passing Valid run: the if's false branch was never taken, so coverage is partial. */
export const partialRun: TestRun = testRunSchema.parse({
  ...runBase,
  id: flowId(32),
  level: "valid",
  passed: true,
  source: "user",
  caseCount: 2,
  failedCaseCount: 0,
  coverage: { covered: 1, total: 2 },
  problemCount: 0,
  warningCount: 0,
  simulatorVersion: "1",
  cases: [
    {
      id: "case-1",
      name: "Sample run",
      passed: true,
      stopped: false,
      trigger: preview('{ "paid": true }'),
      steps: [
        {
          nodeKey: "order_webhook",
          label: "Order webhook",
          nodeType: "n8n-nodes-base.webhook",
          position: 1,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview("{}"),
          output: preview('{ "paid": true }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "is_paid",
          label: "Is paid order",
          nodeType: "n8n-nodes-base.if",
          position: 2,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: ["true"],
          input: preview('{ "paid": true }'),
          output: preview('{ "paid": true }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "notify_team",
          label: "Notify team",
          nodeType: "n8n-nodes-base.slack",
          position: 3,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview('{ "paid": true }'),
          output: preview('{ "paid": true }'),
          action: {
            kind: "send",
            text: "Would post a Slack message to YOUR_SLACK_CHANNEL",
            fields: [{ name: "Text", value: "New paid order" }],
            count: 1,
          },
          problems: [],
        },
      ],
    },
    {
      id: "case-2",
      name: "Sample run",
      passed: true,
      stopped: false,
      trigger: preview('{ "paid": true }'),
      steps: [
        {
          nodeKey: "order_webhook",
          label: "Order webhook",
          nodeType: "n8n-nodes-base.webhook",
          position: 1,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview("{}"),
          output: preview('{ "paid": true }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "is_paid",
          label: "Is paid order",
          nodeType: "n8n-nodes-base.if",
          position: 2,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: ["true"],
          input: preview('{ "paid": true }'),
          output: preview('{ "paid": true }'),
          action: null,
          problems: [],
        },
        {
          nodeKey: "notify_team",
          label: "Notify team",
          nodeType: "n8n-nodes-base.slack",
          position: 3,
          status: "passed",
          itemsIn: 1,
          itemsOut: 1,
          branchesTaken: [],
          input: preview('{ "paid": true }'),
          output: preview('{ "paid": true }'),
          action: {
            kind: "send",
            text: "Would post a Slack message to YOUR_SLACK_CHANNEL",
            fields: [{ name: "Text", value: "New paid order" }],
            count: 1,
          },
          problems: [],
        },
      ],
    },
  ],
  branches: [
    {
      nodeKey: "is_paid",
      label: "Is paid order",
      output: 0,
      outputLabel: "true",
      covered: true,
      coveredBy: ["case-1", "case-2"],
      note: null,
    },
    {
      nodeKey: "is_paid",
      label: "Is paid order",
      output: 1,
      outputLabel: "false",
      covered: false,
      coveredBy: [],
      note: "Flow Motion could not build sample data that takes this branch.",
    },
  ],
  expectedSetup: { credentials: ["Slack"], placeholders: ["YOUR_SLACK_CHANNEL"] },
});

/** A run that stopped early on a simulator limit (no case ran). */
export const limitRun: TestRun = testRunSchema.parse({
  ...runBase,
  id: flowId(33),
  level: "valid",
  passed: false,
  source: "generation",
  error: "limit",
  caseCount: 0,
  failedCaseCount: 0,
  coverage: { covered: 0, total: 0 },
  problemCount: 0,
  warningCount: 0,
  simulatorVersion: "1",
  cases: [],
  branches: [],
  expectedSetup: { credentials: [], placeholders: [] },
});

/** A run that ended on an unexpected exception (no case ran). */
export const internalRun: TestRun = testRunSchema.parse({
  ...runBase,
  id: flowId(34),
  level: "valid",
  passed: false,
  source: "user",
  error: "internal",
  caseCount: 0,
  failedCaseCount: 0,
  coverage: { covered: 0, total: 0 },
  problemCount: 0,
  warningCount: 0,
  simulatorVersion: "1",
  cases: [],
  branches: [],
  expectedSetup: { credentials: [], placeholders: [] },
});

function testSummary(run: TestRun): TestRunSummary {
  return testRunSummarySchema.parse({
    id: run.id,
    level: run.level,
    passed: run.passed,
    createdAt: run.createdAt,
    source: run.source,
    error: run.error,
    caseCount: run.caseCount,
    failedCaseCount: run.failedCaseCount,
    coverage: run.coverage,
    problemCount: run.problemCount,
    warningCount: run.warningCount,
  });
}

export const simulatedSummary = testSummary(simulatedRun);
export const bugSummary = testSummary(bugRun);
export const partialSummary = testSummary(partialRun);
export const limitSummary = testSummary(limitRun);
export const internalSummary = testSummary(internalRun);

/** `GET /api/flows` rows covering every list tag state (design.md "Flows page"). */
export const testFlowSummaries: FlowSummary[] = [
  summary({ ...readyFlow, id: flowId(21) }, bugSummary),
  summary({ ...readyFlow, id: flowId(22) }, partialSummary),
  summary({ ...readyFlow, id: flowId(23) }, simulatedSummary),
  summary({ ...readyFlow, id: flowId(25) }),
  summary({ ...generatingFlow, id: flowId(24) }),
];

// --- Phase 4b (OC-22): replay fixtures, each a flow plus a run on it (parsed with the DTO schemas) ---

const replayNode = (
  key: string,
  label: string,
  shortType: string,
  column: number,
  row: number,
  shape: { inputs?: number; outputLabels?: string[]; isTrigger?: boolean; tier?: 1 | 2 } = {},
): FlowNodeView => {
  const outputLabels = shape.outputLabels ?? [""];
  return {
    key,
    label,
    nodeType: `${base}${shortType}`,
    tier: shape.tier ?? 1,
    isTrigger: shape.isTrigger ?? false,
    params: {},
    credential: null,
    sourceFiles: [],
    notes: null,
    position: at(column, row),
    inputs: shape.inputs ?? (shape.isTrigger === true ? 0 : 1),
    outputs: outputLabels.length,
    outputLabels,
  };
};

type ReplayStepInput = {
  key: string;
  label: string;
  shortType: string;
  position: number;
  status: "passed" | "failed" | "not_reached" | "stopped";
  itemsOut?: number;
  branchesTaken?: string[];
  problems?: TestRun["cases"][number]["steps"][number]["problems"];
};

const replayStep = (step: ReplayStepInput): TestRun["cases"][number]["steps"][number] => {
  const ran = step.status !== "not_reached";
  const itemsOut = step.itemsOut ?? (ran ? 1 : 0);
  return {
    nodeKey: step.key,
    label: step.label,
    nodeType: `${base}${step.shortType}`,
    position: step.position,
    status: step.status,
    itemsIn: ran ? 1 : 0,
    itemsOut,
    branchesTaken: step.branchesTaken ?? [],
    input: ran ? preview('{ "order_id": 1042 }') : null,
    output: ran ? preview('{ "order_id": 1042 }', itemsOut) : null,
    action: null,
    problems: step.problems ?? [],
  };
};

type ReplayCaseInput = {
  id: string;
  name: string;
  stopped?: boolean;
  steps: ReplayStepInput[];
};

function replayRun(n: number, cases: ReplayCaseInput[], branches: TestRun["branches"]): TestRun {
  const results = cases.map((testCase) => {
    const steps = testCase.steps.map(replayStep);
    return {
      id: testCase.id,
      name: testCase.name,
      passed: !steps.some((step) => step.status === "failed"),
      stopped: testCase.stopped ?? false,
      trigger: preview('{ "order_id": 1042 }'),
      steps,
    };
  });
  const allSteps = results.flatMap((testCase) => testCase.steps);
  const withSeverity = (severity: "error" | "warning") =>
    allSteps.filter((step) => step.problems.some((problem) => problem.severity === severity)).length;
  const failedCaseCount = results.filter((testCase) => !testCase.passed).length;
  const covered = branches.filter((branch) => branch.covered).length;
  const passed = failedCaseCount === 0;
  return testRunSchema.parse({
    ...runBase,
    id: flowId(n),
    level: passed && covered === branches.length ? "simulated" : "valid",
    passed,
    source: "user",
    caseCount: results.length,
    failedCaseCount,
    coverage: { covered, total: branches.length },
    problemCount: withSeverity("error"),
    warningCount: withSeverity("warning"),
    simulatorVersion: "1",
    cases: results,
    branches,
    expectedSetup: { credentials: [], placeholders: [] },
  });
}

const coveredBranch = (nodeKey: string, label: string, output: number, outputLabel: string, caseId: string) => ({
  nodeKey,
  label,
  output,
  outputLabel,
  covered: true,
  coveredBy: [caseId],
  note: null,
});

const replayFlowOf = (n: number, name: string, nodes: FlowNodeView[], edges: FlowEdgeView[]) =>
  flow(n, {
    status: "ready",
    n8nVersion: "1.74.3",
    catalogVersion: "1.74.3",
    name,
    nodes,
    edges,
    checklist: emptyChecklist,
  });

/** webhook → if → (true) emailSend / (false) respondToWebhook → noOp; one case per branch. */
export const replayIfFlow = replayFlowOf(
  40,
  "Email paid orders",
  [
    replayNode("order_webhook", "Order webhook", "webhook", 0, 0, { isTrigger: true }),
    replayNode("is_paid", "Is paid order", "if", 1, 0, { outputLabels: ["true", "false"] }),
    replayNode("send_receipt", "Send receipt", "emailSend", 2, 0, { tier: 2 }),
    replayNode("reply_unpaid", "Reply unpaid", "respondToWebhook", 2, 1),
    replayNode("log_unpaid", "Log unpaid", "noOp", 3, 1),
  ],
  [
    edge("order_webhook", 0, "is_paid", 0),
    edge("is_paid", 0, "send_receipt", 0),
    edge("is_paid", 1, "reply_unpaid", 0),
    edge("reply_unpaid", 0, "log_unpaid", 0),
  ],
);

export const replayIfRun = replayRun(
  41,
  [
    {
      id: "case-1",
      name: "Is paid order: true",
      steps: [
        { key: "order_webhook", label: "Order webhook", shortType: "webhook", position: 1, status: "passed" },
        { key: "is_paid", label: "Is paid order", shortType: "if", position: 2, status: "passed", branchesTaken: ["true"] },
        { key: "send_receipt", label: "Send receipt", shortType: "emailSend", position: 3, status: "passed" },
        { key: "reply_unpaid", label: "Reply unpaid", shortType: "respondToWebhook", position: 4, status: "not_reached" },
        { key: "log_unpaid", label: "Log unpaid", shortType: "noOp", position: 5, status: "not_reached" },
      ],
    },
    {
      id: "case-2",
      name: "Is paid order: false",
      steps: [
        { key: "order_webhook", label: "Order webhook", shortType: "webhook", position: 1, status: "passed" },
        { key: "is_paid", label: "Is paid order", shortType: "if", position: 2, status: "passed", branchesTaken: ["false"] },
        { key: "send_receipt", label: "Send receipt", shortType: "emailSend", position: 3, status: "not_reached" },
        { key: "reply_unpaid", label: "Reply unpaid", shortType: "respondToWebhook", position: 4, status: "passed" },
        { key: "log_unpaid", label: "Log unpaid", shortType: "noOp", position: 5, status: "passed" },
      ],
    },
  ],
  [
    coveredBranch("is_paid", "Is paid order", 0, "true", "case-1"),
    coveredBranch("is_paid", "Is paid order", 1, "false", "case-2"),
  ],
);

/** The BUG-1 flow `bugRun` ran on: webhook → if → (true) set → emailSend; the false output is unused. */
export const bugFlow = replayFlowOf(
  42,
  "Email reservation guests",
  [
    replayNode("order_webhook", "Order webhook", "webhook", 0, 0, { isTrigger: true }),
    replayNode("check_reservation", "Check reservation", "if", 1, 0, { outputLabels: ["true", "false"] }),
    replayNode("set_name", "Set full name", "set", 2, 0),
    replayNode("email_guest", "Email guest", "emailSend", 3, 0, { tier: 2 }),
  ],
  [
    edge("order_webhook", 0, "check_reservation", 0),
    edge("check_reservation", 0, "set_name", 0),
    edge("set_name", 0, "email_guest", 0),
  ],
);

/** A switch with a case named "fallback" next to the real fallback output: its outputs are unknown (D-114). */
export const replaySwitchFlow = replayFlowOf(
  43,
  "Route orders",
  [
    replayNode("order_webhook", "Order webhook", "webhook", 0, 0, { isTrigger: true }),
    replayNode("route", "Route by status", "switch", 1, 0, { outputLabels: ["paid", "fallback", "fallback"] }),
    replayNode("mark_paid", "Mark paid", "set", 2, 0),
    replayNode("mark_case", "Mark fallback case", "set", 2, 1),
    replayNode("mark_other", "Mark other", "set", 2, 2),
  ],
  [
    edge("order_webhook", 0, "route", 0),
    edge("route", 0, "mark_paid", 0),
    edge("route", 1, "mark_case", 0),
    edge("route", 2, "mark_other", 0),
  ],
);

export const replaySwitchRun = replayRun(
  44,
  [
    {
      id: "case-1",
      name: "Route by status: fallback",
      steps: [
        { key: "order_webhook", label: "Order webhook", shortType: "webhook", position: 1, status: "passed" },
        { key: "route", label: "Route by status", shortType: "switch", position: 2, status: "passed", branchesTaken: ["fallback"] },
        { key: "mark_paid", label: "Mark paid", shortType: "set", position: 3, status: "not_reached" },
        { key: "mark_case", label: "Mark fallback case", shortType: "set", position: 4, status: "passed" },
        { key: "mark_other", label: "Mark other", shortType: "set", position: 5, status: "not_reached" },
      ],
    },
  ],
  [coveredBranch("route", "Route by status", 1, "fallback", "case-1")],
);

/** webhook → if → (true) set / (false) set → merge → respondToWebhook; only the true branch runs. */
export const replayMergeFlow = replayFlowOf(
  45,
  "Tag and reply",
  [
    replayNode("order_webhook", "Order webhook", "webhook", 0, 0, { isTrigger: true }),
    replayNode("is_paid", "Is paid order", "if", 1, 0, { outputLabels: ["true", "false"] }),
    replayNode("tag_paid", "Tag paid", "set", 2, 0),
    replayNode("tag_unpaid", "Tag unpaid", "set", 2, 1),
    replayNode("join", "Join branches", "merge", 3, 0, { inputs: 2 }),
    replayNode("reply", "Reply to caller", "respondToWebhook", 4, 0),
  ],
  [
    edge("order_webhook", 0, "is_paid", 0),
    edge("is_paid", 0, "tag_paid", 0),
    edge("is_paid", 1, "tag_unpaid", 0),
    edge("tag_paid", 0, "join", 0),
    edge("tag_unpaid", 0, "join", 1),
    edge("join", 0, "reply", 0),
  ],
);

export const replayMergeRun = replayRun(
  46,
  [
    {
      id: "case-1",
      name: "Is paid order: true",
      steps: [
        { key: "order_webhook", label: "Order webhook", shortType: "webhook", position: 1, status: "passed" },
        { key: "is_paid", label: "Is paid order", shortType: "if", position: 2, status: "passed", branchesTaken: ["true"] },
        { key: "tag_paid", label: "Tag paid", shortType: "set", position: 3, status: "passed" },
        { key: "tag_unpaid", label: "Tag unpaid", shortType: "set", position: 4, status: "not_reached" },
        { key: "join", label: "Join branches", shortType: "merge", position: 5, status: "passed" },
        { key: "reply", label: "Reply to caller", shortType: "respondToWebhook", position: 6, status: "passed" },
      ],
    },
  ],
  [
    coveredBranch("is_paid", "Is paid order", 0, "true", "case-1"),
    {
      nodeKey: "is_paid",
      label: "Is paid order",
      output: 1,
      outputLabel: "false",
      covered: false,
      coveredBy: [],
      note: "No test case reached this branch.",
    },
  ],
);

/** schedule → splitInBatches → (loop) set → back to splitInBatches; (done) noOp. */
export const replayLoopFlow = replayFlowOf(
  47,
  "Save rows in batches",
  [
    replayNode("every_hour", "Every hour", "scheduleTrigger", 0, 0, { isTrigger: true }),
    replayNode("batches", "In batches", "splitInBatches", 1, 0, { outputLabels: ["done", "loop"] }),
    replayNode("save_row", "Save row", "set", 2, 1),
    replayNode("finish", "Finish", "noOp", 2, 0),
  ],
  [
    edge("every_hour", 0, "batches", 0),
    edge("batches", 0, "finish", 0),
    edge("batches", 1, "save_row", 0),
    edge("save_row", 0, "batches", 0),
  ],
);

export const replayLoopRun = replayRun(
  48,
  [
    {
      id: "case-1",
      name: "Sample run",
      steps: [
        { key: "every_hour", label: "Every hour", shortType: "scheduleTrigger", position: 1, status: "passed" },
        {
          key: "batches",
          label: "In batches",
          shortType: "splitInBatches",
          position: 2,
          status: "passed",
          itemsOut: 3,
          branchesTaken: ["done", "loop"],
        },
        { key: "save_row", label: "Save row", shortType: "set", position: 3, status: "passed", itemsOut: 3 },
        { key: "finish", label: "Finish", shortType: "noOp", position: 4, status: "passed", itemsOut: 3 },
      ],
    },
  ],
  [
    coveredBranch("batches", "In batches", 0, "done", "case-1"),
    coveredBranch("batches", "In batches", 1, "loop", "case-1"),
  ],
);

/** webhook → if → (true) stopAndError / (false) respondToWebhook; the case stops on purpose. */
export const replayStopFlow = replayFlowOf(
  49,
  "Reject unpaid orders",
  [
    replayNode("order_webhook", "Order webhook", "webhook", 0, 0, { isTrigger: true }),
    replayNode("is_unpaid", "Is unpaid", "if", 1, 0, { outputLabels: ["true", "false"] }),
    replayNode("reject", "Reject order", "stopAndError", 2, 0, { outputLabels: [] }),
    replayNode("reply", "Reply to caller", "respondToWebhook", 2, 1),
  ],
  [
    edge("order_webhook", 0, "is_unpaid", 0),
    edge("is_unpaid", 0, "reject", 0),
    edge("is_unpaid", 1, "reply", 0),
  ],
);

export const replayStopRun = replayRun(
  50,
  [
    {
      id: "case-1",
      name: "Is unpaid: true",
      stopped: true,
      steps: [
        { key: "order_webhook", label: "Order webhook", shortType: "webhook", position: 1, status: "passed" },
        { key: "is_unpaid", label: "Is unpaid", shortType: "if", position: 2, status: "passed", branchesTaken: ["true"] },
        { key: "reject", label: "Reject order", shortType: "stopAndError", position: 3, status: "stopped", itemsOut: 0 },
        { key: "reply", label: "Reply to caller", shortType: "respondToWebhook", position: 4, status: "not_reached" },
      ],
    },
  ],
  [
    coveredBranch("is_unpaid", "Is unpaid", 0, "true", "case-1"),
    {
      nodeKey: "is_unpaid",
      label: "Is unpaid",
      output: 1,
      outputLabel: "false",
      covered: false,
      coveredBy: [],
      note: "No test case reached this branch.",
    },
  ],
);

// --- Phase 5a (OC-27, D-131): platform tags ---

/** Two flows of one recommendation, same name, one per platform: told apart only by their tag. */
export const platformPairSummaries: FlowSummary[] = [
  { ...summary(readyFlow), id: flowId(301), platform: "n8n" },
  { ...summary(readyFlow), id: flowId(302), platform: "make" },
];

/** A ready flow whose platform is not live (not expected): tag shown, no download or review button. */
export const makeFlow = flow(303, { ...ready, importVerified: false, readiness: readyReadiness, platform: "make" });
