export interface DefaultSop {
  sopId: string;
  title: string;
  content: string;
}

/** Default treasury SOP corpus seeded into `sop_documents` on first use. */
export const DEFAULT_SOPS: DefaultSop[] = [
  {
    sopId: "SOP-LIQ-001",
    title: "Intraday Liquidity Buffer Breach Protocol",
    content:
      "When projected p10 balance falls below the 10% intraday buffer or the minimum buffer threshold, treasury ops must initiate an intra-day repo drawdown within 15 minutes and notify the liquidity desk. The approver and the executor must be two different people. Record an immutable audit event for every drawdown.",
  },
  {
    sopId: "SOP-FRD-002",
    title: "Transaction Anomaly & Velocity Escalation",
    content:
      "Transactions flagged by Isolation Forest with normalized risk >= 0.75, or off-hours velocity spikes, must be routed to alert-case-service for dual-control verification before settlement release. The analyst records an Accept, Modify or Reject decision with a short note.",
  },
  {
    sopId: "SOP-FX-003",
    title: "Cross-Border Corridor Liquidity Rebalancing",
    content:
      "If forecasted net outflows exceed 25% of corridor liquidity within a 24 hour horizon, trigger an automated sweep from primary nostros and log an immutable audit event. Treasury Operations executes the sweep. If the sweep exceeds the corridor limit, the Risk Controller must give a second sign-off.",
  },
  {
    sopId: "SOP-REC-004",
    title: "Nostro Break Triage & Resolution",
    content:
      "Cash breaks above USD 50,000 or older than 2 business days need a documented root cause before they can be closed. Use match, partial, split, adjustment or write-off actions. Write-offs need four-eyes approval. Every resolution records a reason code and a note.",
  },
  {
    sopId: "SOP-SET-005",
    title: "Cut-off Queue & Dual-Control Release",
    content:
      "Release payments before the market cut-off. Queue items with less than 30 minutes to cut-off are flagged for priority handling. A pending release needs dual control before release. If a release fails or misses cut-off, escalate to the Risk Controller. The AI co-pilot can draft a briefing, but it cannot approve or release a payment.",
  },
  {
    sopId: "SOP-RSK-006",
    title: "Model Risk & Manual Override Governance",
    content:
      "Manual model overrides need a written rationale and approval by the model risk officer. Review each override within 5 business days. Feature drift with PSI above 0.2 triggers a retraining review. A model gate must be approved before a new model version can be used in production.",
  },
  {
    sopId: "SOP-BCBS-007",
    title: "BCBS 248 Intraday Reporting & Reconciliation",
    content:
      "Produce BCBS 248 liquidity reports at least once per day. Reconcile every snapshot before you export a reporting pack. Acknowledged breaches must be resubmitted within the reporting window. Keep the audit trail immutable and verify each event before sign-off.",
  },
  {
    sopId: "SOP-GOV-008",
    title: "Data Protection & Evidence Verification",
    content:
      "Tokenize account numbers, IBANs, emails and phone numbers before any LLM or vector ingestion. Verify every RAG claim against raw camt.052, camt.053, camt.054, MT940 or MT942 evidence. The guardrail blocks ungrounded numbers. AI output is a draft for human review and never moves funds.",
  },
];
