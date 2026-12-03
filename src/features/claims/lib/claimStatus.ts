import type { Claim } from '../api/claimsApi';

export type ClaimBadgeStatus = 'info' | 'warning' | 'success' | 'error';

export type ClaimStepKey = 'evidence' | 'investigation' | 'decision' | 'credit';

export type ClaimStepState = 'done' | 'current' | 'upcoming' | 'rejected' | 'skipped';

export type ClaimNextStepKey =
  | 'rejected'
  | 'credited'
  | 'approvedZero'
  | 'creditPending'
  | 'needEvidence'
  | 'needInvestigation'
  | 'needDecision';

export interface ClaimStep {
  readonly key: ClaimStepKey;
  readonly state: ClaimStepState;
}

export interface ClaimProgress {
  readonly hasVerifiedEvidence: boolean;
  readonly verifiedEvidenceCount: number;
  readonly steps: readonly ClaimStep[];
  readonly nextStepKey: ClaimNextStepKey;
  readonly nextStepTone: ClaimBadgeStatus;
}

/** Distinct visual tone per claim status so queue items and headers read clearly at a glance. */
export function claimStatusBadge(status: Claim['status']): ClaimBadgeStatus {
  switch (status) {
    case 'OPEN':
      return 'info';
    case 'INVESTIGATING':
      return 'warning';
    case 'APPROVED':
      return 'info';
    case 'CREDITED':
      return 'success';
    case 'REJECTED':
      return 'error';
  }
}

export function deriveClaimProgress(
  claim: Pick<
    Claim,
    'status' | 'creditState' | 'investigationCompletedAt' | 'responsibility' | 'evidence'
  >,
): ClaimProgress {
  const verifiedEvidenceCount = claim.evidence.filter((photo) => Boolean(photo.verifiedAt)).length;
  const hasVerifiedEvidence = verifiedEvidenceCount > 0;
  const investigationDone = Boolean(claim.investigationCompletedAt);
  const decided =
    claim.status === 'APPROVED' || claim.status === 'CREDITED' || claim.status === 'REJECTED';

  const evidenceState: ClaimStepState = hasVerifiedEvidence || decided ? 'done' : 'current';

  const investigationState: ClaimStepState =
    investigationDone || decided ? 'done' : hasVerifiedEvidence ? 'current' : 'upcoming';

  const decisionState: ClaimStepState =
    claim.status === 'REJECTED'
      ? 'rejected'
      : claim.status === 'APPROVED' || claim.status === 'CREDITED'
        ? 'done'
        : hasVerifiedEvidence && investigationDone
          ? 'current'
          : 'upcoming';

  const creditState: ClaimStepState =
    claim.status === 'REJECTED' || (claim.status === 'APPROVED' && claim.creditState === 'NOT_DUE')
      ? 'skipped'
      : claim.status === 'CREDITED' || claim.creditState === 'POSTED'
        ? 'done'
        : claim.status === 'APPROVED'
          ? 'current'
          : 'upcoming';

  let nextStepKey: ClaimNextStepKey;
  let nextStepTone: ClaimBadgeStatus;

  if (claim.status === 'REJECTED') {
    nextStepKey = 'rejected';
    nextStepTone = 'error';
  } else if (claim.status === 'CREDITED' || claim.creditState === 'POSTED') {
    nextStepKey = 'credited';
    nextStepTone = 'success';
  } else if (claim.status === 'APPROVED' && claim.creditState === 'NOT_DUE') {
    nextStepKey = 'approvedZero';
    nextStepTone = 'info';
  } else if (claim.status === 'APPROVED') {
    nextStepKey = 'creditPending';
    nextStepTone = 'info';
  } else if (!hasVerifiedEvidence) {
    nextStepKey = 'needEvidence';
    nextStepTone = 'warning';
  } else if (!investigationDone) {
    nextStepKey = 'needInvestigation';
    nextStepTone = 'info';
  } else {
    nextStepKey = 'needDecision';
    nextStepTone = 'warning';
  }

  return {
    hasVerifiedEvidence,
    verifiedEvidenceCount,
    steps: [
      { key: 'evidence', state: evidenceState },
      { key: 'investigation', state: investigationState },
      { key: 'decision', state: decisionState },
      { key: 'credit', state: creditState },
    ],
    nextStepKey,
    nextStepTone,
  };
}
