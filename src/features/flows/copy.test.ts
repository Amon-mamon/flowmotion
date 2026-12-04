import { describe, expect, it } from "vitest";

import {
  FLOW_COPY,
  actionCountText,
  branchRowLabel,
  branchTestedInText,
  branchesCountText,
  compatibleText,
  credentialText,
  downloadErrorText,
  flowFailedMessage,
  importNotVerifiedText,
  majorMinor,
  previewHeadingText,
  replayCaseOptionText,
  replayFinishedAnnouncement,
  replayProgressText,
  replayStepAnnouncement,
  replayStepRowText,
  replaySummaryText,
  runStateSrText,
  reviewTestPassedText,
  reviewTestProblemsText,
  setupAllDoneText,
  setupCopyAriaLabel,
  setupProgressText,
  setupSectionDoneText,
  setupTabAriaLabel,
  setupUsedByText,
  sizeLine,
  stepItemsText,
  stepTookText,
  testMetaText,
  usedByText,
} from "@/features/flows/copy";
import type { JobErrorCode } from "@/features/flows/schemas";

describe("flow copy (design.md exact strings)", () => {
  it("fixed strings", () => {
    expect(FLOW_COPY).toMatchObject({
      backToAnalysis: "Back to analysis",
      triggerSr: "Trigger",
      needsCredentialSr: "Needs a credential",
      validBadge: "Valid",
      validSentence: "Passed Flow Motion's structure checks. It has not been tested with mock data yet.",
      simulatedBadge: "Simulated",
      simulatedSentence:
        "Every step passed with sample data in Flow Motion. Last step: add your credentials in n8n and run it once to go live.",
      validTestedSentence:
        "Passed Flow Motion's structure checks and its test on mock data. Some branches were not tested.",
      validFoundProblemsSentence:
        "Passed Flow Motion's structure checks. The last test on mock data found problems.",
      validTestUnfinishedSentence:
        "Passed Flow Motion's structure checks. The last test on mock data could not finish.",
      testFoundProblems: "Test found problems",
      generating: "Generating your flow. This usually takes less than two minutes.",
      triggerTag: "Trigger",
      noParameters: "No parameters",
      noCredential: "No credential needed",
      noSourceFiles: "None",
      exportHeading: "Export to n8n",
      exportSubheading: "Before you run it in n8n",
      credentialsHeading: "Credentials to connect",
      noCredentials: "No credentials needed.",
      placeholdersHeading: "Values to replace",
      noPlaceholders: "Nothing to replace.",
      warningsHeading: "Check before activating",
      download: "Download n8n JSON",
      downloadPending: "Preparing…",
      exportHelper: "In n8n, choose Import from File and select this file. Flow Motion does not run flows for you.",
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
      dailyCapGenerations: "Daily limit reached (30 flows per day). It resets at 00:00 UTC.",
      rateLimited: "Too many requests, try again in a minute",
      staleTitle: "This analysis is out of date",
      staleBody: "New commits were pushed after this analysis. The flow would be built from the analyzed commit",
      generateAnyway: "Generate anyway",
      reanalyze: "Re-analyze",
      noFlows: "No flows yet",
      noFlowsDescription: "Generated flows will appear here once a project has been analyzed.",
      flowsLoadFailed: "Could not load flows",
      statusGenerating: "Generating",
      statusReady: "Ready",
      statusFailed: "Failed",
      explanationHeading: "How this automation works",
      startsWhen: "Starts when",
      stepsLabel: "Steps",
      noSteps: "This flow has no steps after the trigger.",
      explanationFooter:
        "Built by Flow Motion from the flow itself, so it matches the file you export.",
      whatItDoesRow: "What it does",
      reviewBeforeExport: "Review before export",
      reviewDescription:
        "Check what this flow does and what you need to set up before you import it into n8n.",
      effectsHeading: "What it does outside n8n",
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
      cancel: "Cancel",
      downloaded: "Downloaded. You can close this window.",
      overviewTab: "Overview",
      testTab: "Test",
      setupGuideTab: "Setup guide",
      tabsLabel: "Flow sections",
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
      copy: "Copy",
      copied: "Copied",
      copyFailed: "Copy failed",
      opensInNewTab: " (opens in a new tab)",
    });
  });

  it("never mentions a provider, a plan, credits, or a guarantee", () => {
    const all = [
      ...Object.values(FLOW_COPY),
      ...(["GENERATION_EXHAUSTED", "AI_UNAVAILABLE", "AI_DISABLED", "INTERNAL"] as const).map(flowFailedMessage),
    ].join(" ");
    expect(all).not.toMatch(/openrouter|anthropic|claude|gpt|credit|upgrade|plan\b|pricing|guarantee/i);
  });

  it("n8n version is shown as major.minor", () => {
    expect(majorMinor("1.74.3")).toBe("1.74");
    expect(majorMinor("2.0")).toBe("2.0");
    expect(majorMinor("latest")).toBeNull();
    expect(majorMinor(null)).toBeNull();
    expect(compatibleText("1.74.3")).toBe("Compatible with n8n 1.74");
    expect(compatibleText(null)).toBeNull();
    expect(importNotVerifiedText("1.74.3")).toBe("Import into n8n 1.74 not yet verified");
    expect(importNotVerifiedText(null)).toBe("Import into n8n not yet verified");
  });

  it("failed messages per error code", () => {
    expect(flowFailedMessage("GENERATION_EXHAUSTED")).toBe("Could not generate a valid flow after 3 attempts.");
    expect(flowFailedMessage("AI_UNAVAILABLE")).toBe("The AI service did not respond. Try again later.");
    expect(flowFailedMessage("AI_DISABLED")).toBe("AI generation is not enabled yet.");
    expect(flowFailedMessage("GITHUB_ACCESS_LOST")).toBe(
      "Flow Motion can no longer read this repository. Reconnect GitHub and try again.",
    );
    expect(flowFailedMessage("JOB_EXPIRED")).toBe("Generation stopped making progress and was cancelled. Try again.");
    const generic = "Something went wrong while generating this flow. Try again.";
    expect(flowFailedMessage("INTERNAL")).toBe(generic);
    expect(flowFailedMessage(null)).toBe(generic);
    expect(flowFailedMessage("SOMETHING_NEW" as unknown as JobErrorCode)).toBe(generic);
  });

  it("credential, used-by, and download error texts", () => {
    expect(credentialText("Slack")).toBe("Needs a Slack credential in n8n");
    expect(credentialText(null)).toBe("No credential needed");
    expect(usedByText(["Notify team", "Log order"])).toBe("used by Notify team, Log order");
    expect(usedByText([])).toBeNull();
    expect(downloadErrorText("EXPORT_NOT_VALID")).toBe(
      "This flow cannot be exported. Generate it again from the recommendation.",
    );
    expect(downloadErrorText("RATE_LIMITED")).toBe("Too many requests, try again in a minute");
    expect(downloadErrorText("INTERNAL")).toBe("Could not download the file. Try again.");
    expect(downloadErrorText(null)).toBe("Could not download the file. Try again.");
  });

  it("size line uses singular forms and omits zero parts (design.md, Phase 3c)", () => {
    expect(sizeLine({ level: "advanced", steps: 7, services: 3, branchPoints: 1 })).toBe(
      "7 steps · 3 services · 1 branch point",
    );
    expect(sizeLine({ level: "quick", steps: 1, services: 0, branchPoints: 0 })).toBe("1 step");
    expect(sizeLine({ level: "quick", steps: 1, services: 1, branchPoints: 0 })).toBe(
      "1 step · 1 service",
    );
    expect(sizeLine({ level: "standard", steps: 4, services: 2, branchPoints: 2 })).toBe(
      "4 steps · 2 services · 2 branch points",
    );
  });

  it("setup guide counts and labels (design.md, Phase 3d)", () => {
    expect(setupTabAriaLabel(3, 9)).toBe("Setup guide, 3 of 9 steps done");
    expect(setupProgressText(0, 5)).toBe("0 of 5 steps done");
    expect(setupProgressText(5, 5)).toBe("5 of 5 steps done");
    expect(setupAllDoneText(9)).toBe("All 9 steps done.");
    expect(setupSectionDoneText(1, 3)).toBe("1 of 3");
    expect(setupUsedByText(["Send receipt"])).toBe("Used by Send receipt");
    expect(setupUsedByText(["Send receipt", "Notify team"])).toBe("Used by Send receipt, Notify team");
    expect(setupUsedByText([])).toBeNull();
    expect(setupCopyAriaLabel("YOUR_SLACK_CHANNEL")).toBe("Copy YOUR_SLACK_CHANNEL");
  });

  it("Test tab lines (design.md, Phase 4)", () => {
    expect(testMetaText("3 hours ago", "user")).toBe("Tested 3 hours ago");
    expect(testMetaText("just now", "generation")).toBe(
      "Tested just now · Run automatically when the flow was generated",
    );
    expect(branchesCountText(1, 2)).toBe("1 of 2 tested");
    expect(branchRowLabel("Is paid order", "true")).toBe("Is paid order → true");
    expect(branchTestedInText(["Sample run", "Is paid order: false"])).toBe(
      "Tested in Sample run, Is paid order: false",
    );
    expect(stepItemsText(1, 0)).toBe("Items: 1 in, 0 out");
    expect(stepTookText(["true"])).toBe("Took: true");
    expect(stepTookText(["true", "false"])).toBe("Took: true, false");
    expect(stepTookText([])).toBe("Took: none");
    expect(actionCountText(3)).toBe(" (3 times)");
    expect(previewHeadingText("Input", 1)).toBe("Input (1 item)");
    expect(previewHeadingText("Output", 2)).toBe("Output (2 items)");
  });
});

describe("review dialog test result copy (design.md Phase 4, OC-20)", () => {
  it("is exact", () => {
    expect(FLOW_COPY.reviewTestHeading).toBe("Test result");
    expect(FLOW_COPY.reviewNotTested).toBe("This flow has not been tested on mock data yet.");
    expect(FLOW_COPY.reviewTestUnfinished).toBe(
      "The last test on mock data could not finish. The flow may not work as expected in n8n.",
    );
    expect(FLOW_COPY.openTestTab).toBe("Open the Test tab");
    expect(FLOW_COPY.reviewCheckboxTestProblems).toBe(
      "I understand what this flow does, what I need to set up in n8n, and that its last test found problems.",
    );
    expect(reviewTestPassedText(1, 2)).toBe("All test cases passed. 1 of 2 branches were tested.");
    expect(reviewTestProblemsText(1, 3)).toBe(
      "The last test on mock data found problems in 1 of 3 test cases. The flow may not work as expected in n8n.",
    );
  });
});

describe("test replay copy (design.md Phase 4b, OC-23 / OC-24)", () => {
  it("node run-state words (sr-only)", () => {
    expect(runStateSrText("neutral")).toBeNull();
    expect(runStateSrText("waiting")).toBe("Waiting");
    expect(runStateSrText("running")).toBe("Running");
    expect(runStateSrText("passed")).toBe("Ran");
    expect(runStateSrText("failed")).toBe("Problem");
    expect(runStateSrText("stopped")).toBe("Stopped on purpose");
    expect(runStateSrText("faded")).toBe("Not reached");
  });

  it("replay section fixed strings", () => {
    expect(FLOW_COPY).toMatchObject({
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
    });
  });

  it("progress, case options, step rows, and announcements", () => {
    expect(replayProgressText(2, 5)).toBe("Step 2 of 5");
    expect(replayCaseOptionText("Sample run", true)).toBe("Sample run · Passed");
    expect(replayCaseOptionText("Is paid order: false", false)).toBe("Is paid order: false · Problems found");
    expect(replayStepRowText(3, "Send receipt")).toBe("3. Send receipt");
    expect(replayStepAnnouncement(1, 3, "Order webhook", "Ran")).toBe("Step 1 of 3, Order webhook: Ran.");
    expect(replayFinishedAnnouncement("All 3 steps that ran passed.")).toBe(
      "Replay finished. All 3 steps that ran passed.",
    );
  });

  it("end summary sentences with singular forms", () => {
    const base = { passed: true, ran: 3, failed: 0, stoppedAt: null, notReached: 0 };
    expect(replaySummaryText(base)).toBe("All 3 steps that ran passed.");
    expect(replaySummaryText({ ...base, ran: 1 })).toBe("The 1 step that ran passed.");
    expect(replaySummaryText({ ...base, passed: false, failed: 1 })).toBe("1 of 3 steps found a problem.");
    expect(replaySummaryText({ ...base, passed: false, failed: 2 })).toBe("2 of 3 steps found problems.");
    expect(replaySummaryText({ ...base, stoppedAt: "Reject order", notReached: 1 })).toBe(
      "All 3 steps that ran passed. The flow stopped on purpose at Reject order. 1 step was not reached.",
    );
    expect(replaySummaryText({ ...base, notReached: 2 })).toBe(
      "All 3 steps that ran passed. 2 steps were not reached.",
    );
  });
});
