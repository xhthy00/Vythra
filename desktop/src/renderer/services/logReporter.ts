import type { PublishingIdentityType } from '@shared/publishing/constants';

import {
  type LogEventAction,
  LogReporterAction,
  LogReporterActionPrefix,
  LogReporterCategory,
  LogReporterEndpoint,
  LogReporterEntry,
  LogReporterProduct,
} from '../../shared/analytics/constants';
export {
  LogReporterAction,
  LogReporterActionPrefix,
  LogReporterCategory,
  LogReporterEndpoint,
  LogReporterEntry,
  LogReporterProduct,
};

type LogParamValue = string | number | boolean | null | undefined;

export type { LogEventAction };

export type LogEventParams = Record<string, LogParamValue> & {
  action: LogEventAction;
};

export interface ReportYdAnalyzerOptions {
  touchpointIdentityType?: PublishingIdentityType;
}

// Compatibility for existing UI callers. Never read identity, queue events or
// contact the former analytics service, even with an old opt-in preference.
export const reportYdAnalyzer = async (
  _params: LogEventParams,
  _options: ReportYdAnalyzerOptions = {},
): Promise<boolean> => false;
