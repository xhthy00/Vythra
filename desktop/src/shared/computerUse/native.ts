/**
 * Shared types and protocol helpers for Vythra's DSH-native Computer Use UI.
 *
 * DSH keeps the authoritative grants and executes CUA itself. These types only
 * describe what Vythra's local renderer is allowed to show or submit.
 */

export const CuaApprovalDecision = {
  Allow: 'allow',
  Deny: 'deny',
} as const;
export type CuaApprovalDecision =
  typeof CuaApprovalDecision[keyof typeof CuaApprovalDecision];

export interface CuaApprovalLabels {
  allow: string;
  deny: string;
  allowAlways?: string;
  denyAlways?: string;
}

export interface CuaApprovalDisplay {
  question?: Record<string, string>;
  detail?: Record<string, string>;
  approve?: Record<string, string>;
}

/**
 * A validated DSH `approval` question projected into a local-only Vythra
 * decision card. Canonical option labels stay in this object; the renderer
 * returns a semantic choice and the main process resolves the label.
 */
export interface CuaApprovalRequest {
  questionId: string;
  question: string;
  detail: string;
  subjectName?: string;
  subjectIcon?: string;
  allowRemember: boolean;
  labels: CuaApprovalLabels;
  display?: CuaApprovalDisplay;
}

export interface CuaApplicationGrantView {
  id: string;
  name: string;
  executablePath?: string;
  iconPath?: string;
  icon?: string | null;
}

export interface CuaApplicationsView {
  allowedApps: CuaApplicationGrantView[];
  blockedApps: CuaApplicationGrantView[];
  persistentAvailable: boolean;
}

export interface CuaSystemInputConfiguration {
  blocked: boolean | null;
  writable: boolean;
}

export interface CuaSystemStatus {
  platform?: string;
  sessionLocked?: boolean | null;
  captureAvailable?: boolean;
  elevated?: boolean;
  /** macOS Accessibility permission for the helper application. */
  accessibility?: boolean;
  /** macOS Screen Recording permission for the helper application. */
  screenRecording?: boolean;
  helper?: { path?: string; name?: string; pid?: number };
  launchApplication?: { name?: string; path?: string; icon?: string };
  [key: string]: unknown;
}

export type CuaSystemPermission = 'accessibility' | 'screenRecording';

export interface CuaAccessView {
  systemInput: CuaSystemInputConfiguration | null;
  systemStatus: CuaSystemStatus | null;
  applications: CuaApplicationsView | null;
  errors: string[];
}

/** Whether the platform-specific permission observations allow normal use. */
export function isComputerUseSystemReady(status: CuaSystemStatus | null | undefined): boolean {
  if (!status) return false;
  if (status.platform === 'windows') {
    return status.sessionLocked === false
      && status.captureAvailable !== false
      && status.elevated !== true;
  }
  if (status.platform === 'darwin') {
    return status.accessibility === true && status.screenRecording === true;
  }
  return false;
}

export interface CuaSessionAppView {
  appId: string;
  appName: string;
  lastUsedAt: number;
  status: 'running' | 'done' | 'inactive';
}

export interface ComputerUseSessionAppsResponse {
  ok: boolean;
  apps?: CuaSessionAppView[];
  error?: string;
}

/** Snapshot of the effective DSH CUA configuration and available permissions. */
export interface ComputerUseState {
  platform: string;
  supported: boolean;
  enabled: boolean;
  applied: boolean;
  blockAnimations: boolean;
  animationsAvailable: boolean;
  access: CuaAccessView | null;
}

export interface ComputerUseStateResponse {
  ok: boolean;
  state?: ComputerUseState;
  error?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asBoundedString(value: unknown, maximum = 4000): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maximum ? trimmed : undefined;
}

function localizedStrings(value: unknown): Record<string, string> | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const result: Record<string, string> = {};
  let count = 0;
  for (const [locale, text] of Object.entries(record)) {
    if (count >= 24) return undefined;
    const bounded = asBoundedString(text);
    if (!bounded) return undefined;
    result[locale] = bounded;
    count += 1;
  }
  return count > 0 ? result : undefined;
}

/**
 * Validate a DSH user-question request carrying a structured approval intent.
 * Returns null for every other question shape, including free-form questions
 * and review intents, so those continue through Vythra's ordinary flow.
 */
export function parseDshCuaApprovalRequest(request: unknown): CuaApprovalRequest | null {
  const envelope = asRecord(request);
  const questions = envelope?.questions;
  if (!Array.isArray(questions) || questions.length !== 1) return null;
  if (envelope?.wait !== undefined) return null;

  const question = asRecord(questions[0]);
  const intent = asRecord(question?.intent);
  if (!question || !intent || intent.kind !== 'approval') return null;
  if (question.multiSelect === true || question.isSecret === true || question.inputType === 'password'
    || question.secretStore !== undefined) return null;

  const questionId = asBoundedString(question.id, 256);
  const questionText = asBoundedString(question.question);
  const detail = asBoundedString(question.detail);
  const allow = asBoundedString(intent.approve, 512);
  const deny = asBoundedString(intent.reject, 512);
  if (!questionId || !questionText || !detail || !allow || !deny) return null;

  const remember = intent.remember === undefined ? undefined : asRecord(intent.remember);
  if (intent.remember !== undefined && !remember) return null;
  const allowAlways = remember ? asBoundedString(remember.approve, 512) : undefined;
  const denyAlways = remember ? asBoundedString(remember.reject, 512) : undefined;
  if (remember && (!allowAlways || !denyAlways)) return null;

  const required = [allow, deny, ...(remember ? [allowAlways!, denyAlways!] : [])];
  if (new Set(required).size !== required.length) return null;
  if (!Array.isArray(question.options) || question.options.length !== required.length) return null;
  const labels: string[] = [];
  for (const option of question.options) {
    const label = asBoundedString(asRecord(option)?.label, 512);
    if (!label) return null;
    labels.push(label);
  }
  if (labels.length !== required.length || required.some((label) => !labels.includes(label))) return null;

  const subject = asRecord(intent.subject);
  const subjectName = asBoundedString(subject?.name, 512);
  const rawIcon = asBoundedString(subject?.icon, 512 * 1024);
  const subjectIcon = rawIcon?.startsWith('data:image/') && rawIcon.includes(';base64,') ? rawIcon : undefined;

  const rawDisplay = asRecord(intent.display);
  const display: CuaApprovalDisplay | undefined = rawDisplay
    ? {
        question: localizedStrings(rawDisplay.question),
        detail: localizedStrings(rawDisplay.detail),
        approve: localizedStrings(rawDisplay.approve),
      }
    : undefined;

  return {
    questionId,
    question: questionText,
    detail,
    ...(subjectName ? { subjectName } : {}),
    ...(subjectIcon ? { subjectIcon } : {}),
    allowRemember: Boolean(remember),
    labels: { allow, deny, ...(allowAlways ? { allowAlways } : {}), ...(denyAlways ? { denyAlways } : {}) },
    ...(display ? { display } : {}),
  };
}

/**
 * Convert a semantic local decision into the one canonical label DSH expects.
 * Unknown attempts to "remember" without a persistent choice fall back to the
 * ordinary choice instead of inventing a label.
 */
export function resolveDshCuaApprovalLabel(
  approval: CuaApprovalRequest,
  decision: CuaApprovalDecision,
  remember: boolean,
): string {
  if (decision === CuaApprovalDecision.Allow) {
    return remember && approval.allowRemember && approval.labels.allowAlways
      ? approval.labels.allowAlways
      : approval.labels.allow;
  }
  return remember && approval.allowRemember && approval.labels.denyAlways
    ? approval.labels.denyAlways
    : approval.labels.deny;
}
