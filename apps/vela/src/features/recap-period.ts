import type { HistoryRecapPeriod } from '@vela/core';
import { parseEnum } from '@vela/skin/src/blocks/listen/props';

const periods = ['week', 'month', 'year', 'all'] as const;

export function recapPeriod(
  parameter: string | undefined,
  legacyState: string | undefined,
  defaultPeriod: () => string,
): HistoryRecapPeriod {
  return parseEnum(parameter || legacyState || defaultPeriod(), periods, 'month');
}
