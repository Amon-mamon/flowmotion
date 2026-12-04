import type { JobErrorCode } from "@/features/flows/schemas";
import type { FlowSizeInfo } from "@/schemas/flow";
import type { NodeRunState } from "@/features/flows/replay/machine";
import type { TestRunSource } from "@/schemas/test-run";

/**
 * User-facing copy for the flow UI. Every string here is fixed by
 * docs/design.md ("Flow page", "Card action area"); change them only with the
 * architect. Nothing names the AI provider, a plan, or credits.
 */
export const FLOW_COPY = {
  backToAnalysis: "Back to analysis",
  /** Level badge and its sentence (testing.md: Phase 3 produces "Valid" only). */
  validBadge: "Valid",
  validSentence: "Passed Flow Motion's structure checks. It has not been tested with mock data yet.",
  /** Phase 4 (D-106, D-108): the header level block follows `latestTestRun`. */
  simulatedBadge: "Simulated",
  simulatedSentence: "Every step passed with sample data in Flow Motion. Last step: add your credentials in n8n and run it once to go live.",
  validTestedSentence:
    "Passed Flow Motion's structure checks and its test on mock data. Some branches were not tested.",
  validFoundProblemsSentence: "Passed Flow Motion's structure checks. The last test on mock data found problems.",
  validTestUnfinishedSentence: "Passed Flow Motion's structure checks. The last test on mock data could not finish.",
  /** Flow list level tag (design.md "Flows page" / "Recent flows"). */
  testFoundProblems: "Test found problems",
  generating: "Generating your flow. This usually takes less than two minutes.",

  // Canvas
  triggerTag: "Trigger",
  /** n8n-style node (Phase 4b): sr-only words on the node button (design.md "Canvas (n8n style)"). */
  triggerSr: "Trigger",
  needsCredentialSr: "Needs a credential",

  // "How this automation works" panel (Phase 3c, design.md)
  explanationHeading: "How this automation works",
  startsWhen: "Starts when",
  stepsLabel: "Steps",
  noSteps: "This flow has no steps after the trigger.",
  explanationFooter: "Built by Flow Motion from the flow itself, so it matches the file you export.",

  // Node inspector
  whatItDoesRow: "What it does",
  typeRow: "Type",
  parametersRow: "Parameters",
  noParameters: "No parameters",
  credentialRow: "Credential",
  noCredential: "No credential needed",
  sourceFilesRow: "Source files",
  noSourceFiles: "None",
  notesRow: "Notes",

  // Export panel
  exportHeading: "Export to n8n",
  exportSubheading: "Before you run it in n8n",
  credentialsHeading: "Credentials to connect",
  noCredentials: "No credentials needed.",
  placeholdersHeading: "Values to replace",
  noPlaceholders: "Nothing to replace.",
  warningsHeading: "Check before activating",
  /** Phase 3c (D-76): the panel's button opens the review dialog. */
  reviewBeforeExport: "Review before export",
  /** Review dialog (Phase 3c, design.md). */
  reviewDescription: "Check what this flow does and what you need to set up before you import it into n8n.",
  effectsHeading: "What it does outside n8n",
  /** Phase 3c review fixes (D-77). */
  readsDataLabel: "Reads data from",
  sendsMessagesLabel: "Sends messages to",
  writesDataLabel: "Writes data to",
  callsLabel: "Calls",
  repliesToCallerLabel: "Answers the webhook caller with",
  publicTriggerNotice: "Anyone who has this flow's webhook URL can start it.",
  publicTriggerAdvice:
    "Before you activate the workflow, turn on authentication in the Webhook node in n8n, unless the flow is meant to be public.",
  noEffects:
    "This flow does not read or write data, send messages, call other services, or answer a webhook caller.",
  fillInHeading: "Fill in after import",
  nothingToFillIn: "Nothing to fill in.",
  reviewCheckbox: "I understand what this flow does and what I need to set up in n8n.",
  /** Phase 4 (D-106): the label when the last test found problems or could not finish. */
  reviewCheckboxTestProblems:
    "I understand what this flow does, what I need to set up in n8n, and that its last test found problems.",
  // Review dialog "Test result" (Phase 4, design.md "Review dialog")
  reviewTestHeading: "Test result",
  reviewNotTested: "This flow has not been tested on mock data yet.",
  reviewTestUnfinished: "The last test on mock data could not finish. The flow may not work as expected in n8n.",
  openTestTab: "Open the Test tab",
  cancel: "Cancel",
  downloaded: "Downloaded. You can close this window.",
  download: "Download n8n JSON",
  downloadPending: "Preparing…",
  exportHelper: "In n8n, choose Import from File and select this file. Flow Motion does not run flows for you.",
  exportNotValid: "This flow cannot be exported. Generate it again from the recommendation.",
  downloadFailed: "Could not download the file. Try again.",
  /** exact (design.md, RATE_LIMITED shared copy) */
  rateLimited: "Too many requests, try again in a minute",

  // Recommendation card action area (D-42)
  generate: "Generate flow",
  generatePending: "Starting…",
  lastAttemptFailed: "The last attempt did not produce a flow.",
  viewDetails: "View details",
  tryAgain: "Try again",
  generatingBadge: "Generating",
  viewProgress: "View progress",
  flowReady: "Flow ready",
  openFlow: "Open flow",
  generateHelper: "Each flow is generated on its own. You can generate up to 30 flows per day.",
  generateFailed: "Could not start generation. Try again.",
  /** exact (design.md "Card action area", DAILY_CAP_REACHED for generation) */
  dailyCapGenerations: "Daily limit reached (30 flows per day). It resets at 00:00 UTC.",

  // Tabs and Setup guide (Phase 3d, design.md "Flow page")
  overviewTab: "Overview",
  testTab: "Test",
  setupGuideTab: "Setup guide",
  tabsLabel: "Flow sections",

  // Test tab (Phase 4, design.md "Test tab"; D-106, D-108)
  testHeading: "Test this flow on mock data",
  testBody:
    "Flow Motion runs every step on sample data it builds from your app's field names. Nothing is sent, written, or called: each step shows what it would do.",
  runTest: "Run test",
  runTestAgain: "Run test again",
  runTestPending: "Running…",
  testLoadFailed: "Could not load the test result.",
  notTestedYet: "Not tested yet.",
  testLimit: "The test stopped because the flow made too much data in the simulation.",
  testInternal: "The test could not finish. Try again.",
  testRunFailed: "Could not run the test. Try again.",
  notCheckedLabel: "Not checked by this test",
  notCheckedBody: "Your real credentials and the values you fill in after import:",
  branchesHeading: "Branches",
  branchNotTested: "Not tested",
  testCasesHeading: "Test cases",
  casePassed: "Passed",
  caseProblems: "Problems found",
  caseStopped: " · Stopped on purpose",
  sampleInputLabel: "Sample input",
  showSampleInput: "Show sample input",
  hideSampleInput: "Hide sample input",
  stepRan: "Ran",
  stepProblem: "Problem",
  stepNotReached: "Not reached",
  stepStopped: "Stopped on purpose",
  nothingSent: "Nothing was sent.",
  sampleRowsUsed: "Sample rows were used instead.",
  showData: "Show data",
  hideData: "Hide data",
  previewNotKept: "Preview not kept for this step.",
  previewCut: "Preview cut to 1,000 characters.",
  /** Header text button that selects the Test tab (design.md "Flow page"). */
  seeTheTest: "See the test",
  setupHeading: "Set up this flow in n8n",
  setupBody:
    "Follow these steps after you download the file. Flow Motion wrote them for the services this flow uses; it does not do them for you.",
  setupSavedLocally: "Your progress is saved in this browser only.",
  setupReset: "Reset progress",
  setupShowSteps: "Show steps",
  setupHideSteps: "Hide steps",
  setupFoundInCode: "Found in your code:",
  setupOfficialGuides: "Official guides",
  setupStatusExisting: "Already in your app",
  setupStatusExtraSetup: "Extra steps",
  setupStatusNewService: "New service",
  setupUnavailable:
    "The setup guide is not available for this flow. The export panel on the Overview tab still lists what to connect.",
  setupOpenFull: "Open the full setup guide",
  /** Setup guide copy button (design.md, D-97). */
  copy: "Copy",
  copied: "Copied",
  copyFailed: "Copy failed",
  /** Screen-reader text after an external link (design.md; leading space). */
  opensInNewTab: " (opens in a new tab)",

  // Stale-analysis dialog (design.md "Card action area", PROJECT_STALE_ANALYSIS)
  staleTitle: "This analysis is out of date",
  /** Followed by " <first 7 of commitSha>." or "." when the sha is null. */
  staleBody: "New commits were pushed after this analysis. The flow would be built from the analyzed commit",
  generateAnyway: "Generate anyway",
  reanalyze: "Re-analyze",

  // Dashboard "Recent flows" (design.md, Phase 3b)
  noFlows: "No flows yet",
  noFlowsDescription: "Generated flows will appear here once a project has been analyzed.",
  flowsLoadFailed: "Could not load flows",
  loadingFlows: "Loading flows",
  statusGenerating: "Generating",
  statusReady: "Ready",
  statusFailed: "Failed",

  // Flows page (/flows, owner request 2026-11-27)
  flowsPageTitle: "Flows",
  flowsPageDescription: "Every flow you have generated, newest first.",
  goToDashboard: "Go to dashboard",
  flowsLimitNote: "Showing your 20 most recent flows.",

  // Test replay (Phase 4b, design.md "Test replay"; OC-23 node words, OC-24 section)
  runStateWaitingSr: "Waiting",
  runStateRunningSr: "Running",
  canvasLabel: "Flow diagram. Use Tab to move between nodes and Enter to open a node.",
  /** Replay mode: Enter selects the step in the side panel, not the inspector (R4b-3). */
  canvasReplayLabel: "Flow diagram. Use Tab to move between nodes and Enter to show a step's details.",
  replayHeading: "Replay of the test run",
  replayBody:
    "This replays the stored test step by step on the canvas. Each step appears once, in canvas order, with the data it got and what it would do. Nothing is sent, written, or called.",
  replayReducedMotion:
    "Animation is off because your device asks for reduced motion. Press Replay, then Next step, to go through the test one step at a time.",
  replayControls: "Replay controls",
  replayCaseLabel: "Test case",
  replayPlay: "Play",
  replayPause: "Pause",
  replayNext: "Next step",
  replayRestart: "Replay",
  replaySpeed: "Speed",
  replaySpeed1: "1x",
  replaySpeed2: "2x",
  replayFinished: "Finished",
  replayStepDetails: "Step details",
  replayRunningStep: "Running this step…",
  replayNotReached: "This step was not reached in this test case.",
  replayFinishedHeading: "Replay finished",
  replaySelectHint: "Select any step on the canvas to see its data.",
  replaySteps: "Steps",
} as const;

/** "1.74.3" → "1.74"; null when the version is missing or not numeric. */
export function majorMinor(version: string | null): string | null {
  if (version === null) return null;
  const match = /^(\d+)\.(\d+)/.exec(version);
  return match ? `${match[1]}.${match[2]}` : null;
}

/** exact (design.md): "Compatible with n8n <major.minor>"; null without a version. */
export function compatibleText(n8nVersion: string | null): string | null {
  const version = majorMinor(n8nVersion);
  return version === null ? null : `Compatible with n8n ${version}`;
}

/** exact (design.md): "Import into n8n <major.minor> not yet verified". */
export function importNotVerifiedText(n8nVersion: string | null): string {
  const version = majorMinor(n8nVersion);
  // The version is always set on a ready flow; without one the notice drops it (contract is silent).
  return version === null ? "Import into n8n not yet verified" : `Import into n8n ${version} not yet verified`;
}

/** exact (design.md): message per failed-flow error code. Never names the AI provider. */
export function flowFailedMessage(code: JobErrorCode | null): string {
  switch (code) {
    case "GENERATION_EXHAUSTED":
      return "Could not generate a valid flow after 3 attempts.";
    case "AI_UNAVAILABLE":
      return "The AI service did not respond. Try again later.";
    case "AI_DISABLED":
      return "AI generation is not enabled yet.";
    case "GITHUB_ACCESS_LOST":
      return "Flow Motion can no longer read this repository. Reconnect GitHub and try again.";
    case "JOB_EXPIRED":
      return "Generation stopped making progress and was cancelled. Try again.";
    default:
      return "Something went wrong while generating this flow. Try again.";
  }
}

/** exact (design.md): "Needs a <name> credential in n8n" or "No credential needed". */
export function credentialText(credential: string | null): string {
  return credential === null ? FLOW_COPY.noCredential : `Needs a ${credential} credential in n8n`;
}

/** exact (design.md): "used by <node labels>"; null when the list is empty. */
export function usedByText(labels: readonly string[]): string | null {
  return labels.length === 0 ? null : `used by ${labels.join(", ")}`;
}

/** exact (design.md): download error by API code. */
export function downloadErrorText(code: string | null): string {
  if (code === "EXPORT_NOT_VALID") return FLOW_COPY.exportNotValid;
  if (code === "RATE_LIMITED") return FLOW_COPY.rateLimited;
  return FLOW_COPY.downloadFailed;
}

/**
 * exact (design.md, Phase 3c): "<steps> steps · <services> services ·
 * <branchPoints> branch points", singular forms for one, and the services or
 * branch-points part omitted when its count is 0.
 */
export function sizeLine(size: FlowSizeInfo): string {
  const parts = [size.steps === 1 ? "1 step" : `${size.steps} steps`];
  if (size.services > 0) parts.push(size.services === 1 ? "1 service" : `${size.services} services`);
  if (size.branchPoints > 0) {
    parts.push(size.branchPoints === 1 ? "1 branch point" : `${size.branchPoints} branch points`);
  }
  return parts.join(" · ");
}

/** exact (design.md, Phase 3d): the Setup guide tab's aria-label. */
export function setupTabAriaLabel(done: number, total: number): string {
  return `Setup guide, ${done} of ${total} steps done`;
}

/** exact (design.md, Phase 3d): "<done> of <total> steps done". */
export function setupProgressText(done: number, total: number): string {
  return `${done} of ${total} steps done`;
}

/** exact (design.md, Phase 3d): "All <total> steps done." when every step is ticked. */
export function setupAllDoneText(total: number): string {
  return `All ${total} steps done.`;
}

/** exact (design.md, Phase 3d): "<done> of <n>" in a section header. */
export function setupSectionDoneText(done: number, total: number): string {
  return `${done} of ${total}`;
}

/** exact (design.md, Phase 3d): "Used by <labels joined ", ">"; null when empty. */
export function setupUsedByText(labels: readonly string[]): string | null {
  return labels.length === 0 ? null : `Used by ${labels.join(", ")}`;
}

/** exact (design.md, Phase 3d): the copy button's accessible name "Copy <value>". */
export function setupCopyAriaLabel(value: string): string {
  return `Copy ${value}`;
}

/** exact (design.md, Phase 4): "Tested <relative date>" plus the automatic-run note. */
export function testMetaText(relativeDate: string, source: TestRunSource): string {
  const automatic = source === "generation" ? " · Run automatically when the flow was generated" : "";
  return `Tested ${relativeDate}${automatic}`;
}

/** exact (design.md, Phase 4): the Branches header count "<covered> of <total> tested". */
export function branchesCountText(covered: number, total: number): string {
  return `${covered} of ${total} tested`;
}

/** exact (design.md, Phase 4): "<label> → <outputLabel>". */
export function branchRowLabel(label: string, outputLabel: string): string {
  return `${label} → ${outputLabel}`;
}

/** exact (design.md, Phase 4): "Tested in <case names joined ", ">". */
export function branchTestedInText(caseNames: readonly string[]): string {
  return `Tested in ${caseNames.join(", ")}`;
}

/** exact (design.md, Phase 4): "Items: <itemsIn> in, <itemsOut> out". */
export function stepItemsText(itemsIn: number, itemsOut: number): string {
  return `Items: ${itemsIn} in, ${itemsOut} out`;
}

/** exact (design.md, Phase 4): "Took: <labels joined ", ">" or "Took: none". */
export function stepTookText(labels: readonly string[]): string {
  return labels.length === 0 ? "Took: none" : `Took: ${labels.join(", ")}`;
}

/** exact (design.md, Phase 4): " (<count> times)" when an action would repeat. */
export function actionCountText(count: number): string {
  return ` (${count} times)`;
}

/** exact (design.md, Phase 4): "Input (<n> items)" / "Output (<n> items)" ("1 item"). */
export function previewHeadingText(name: string, count: number): string {
  return `${name} (${count} ${count === 1 ? "item" : "items"})`;
}

/** exact (design.md "Review dialog", Phase 4): a passing Valid run. */
export function reviewTestPassedText(covered: number, total: number): string {
  return `All test cases passed. ${covered} of ${total} branches were tested.`;
}

/** exact (design.md "Review dialog", Phase 4): a failing run with no run error. */
export function reviewTestProblemsText(failedCaseCount: number, caseCount: number): string {
  return `The last test on mock data found problems in ${failedCaseCount} of ${caseCount} test cases. The flow may not work as expected in n8n.`;
}

/**
 * exact (design.md "Test replay"): the sr-only word a replay node appends to
 * its button text; null for `neutral` (outside a test case).
 */
export function runStateSrText(state: NodeRunState): string | null {
  switch (state) {
    case "neutral":
      return null;
    case "waiting":
      return FLOW_COPY.runStateWaitingSr;
    case "running":
      return FLOW_COPY.runStateRunningSr;
    case "passed":
      return FLOW_COPY.stepRan;
    case "failed":
      return FLOW_COPY.stepProblem;
    case "stopped":
      return FLOW_COPY.stepStopped;
    case "faded":
      return FLOW_COPY.stepNotReached;
  }
}

/** exact (design.md "Test replay"): "Step <k> of <n>". */
export function replayProgressText(step: number, total: number): string {
  return `Step ${step} of ${total}`;
}

/** exact (design.md "Test replay"): case picker option "<case name> · Passed" / "· Problems found". */
export function replayCaseOptionText(name: string, passed: boolean): string {
  return `${name} · ${passed ? FLOW_COPY.casePassed : FLOW_COPY.caseProblems}`;
}

/** exact (design.md "Test replay", reduced-motion step list): "<position>. <label>". */
export function replayStepRowText(position: number, label: string): string {
  return `${position}. ${label}`;
}

export type ReplaySummaryInput = {
  passed: boolean;
  /** Steps that ran (not `not_reached`). */
  ran: number;
  /** Steps with an error. */
  failed: number;
  /** Label of the step that stopped on purpose, or null. */
  stoppedAt: string | null;
  /** Steps not reached. */
  notReached: number;
};

/** exact (design.md "Test replay"): the end summary sentence(s) of the side panel and live region. */
export function replaySummaryText({ passed, ran, failed, stoppedAt, notReached }: ReplaySummaryInput): string {
  let text: string;
  if (passed) text = ran === 1 ? "The 1 step that ran passed." : `All ${ran} steps that ran passed.`;
  else text = failed === 1 ? `1 of ${ran} steps found a problem.` : `${failed} of ${ran} steps found problems.`;
  if (stoppedAt !== null) text += ` The flow stopped on purpose at ${stoppedAt}.`;
  if (notReached > 0) text += notReached === 1 ? " 1 step was not reached." : ` ${notReached} steps were not reached.`;
  return text;
}

/** exact (design.md "Test replay", live region): "Step <k> of <n>, <label>: <status word>." */
export function replayStepAnnouncement(step: number, total: number, label: string, word: string): string {
  return `Step ${step} of ${total}, ${label}: ${word}.`;
}

/** exact (design.md "Test replay", live region): "Replay finished. <end summary>". */
export function replayFinishedAnnouncement(summary: string): string {
  return `Replay finished. ${summary}`;
}
