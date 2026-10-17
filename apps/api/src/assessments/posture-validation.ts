import { POSTURE_CHECKLIST } from '@personallife/contracts';
import type { PostureFinding } from '@personallife/contracts';
import { ValidationError } from '../common/errors/domain-error';

export interface FindingError {
  path: string;
  message: string;
}

/**
 * RN33 and section 8.5: a deviation must belong to the checklist of its view, and the same deviation
 * appears at most once in a view. Pure function, no framework.
 */
export function postureFindingErrors(findings: readonly PostureFinding[]): FindingError[] {
  const errors: FindingError[] = [];
  const seen = new Set<string>();
  findings.forEach((finding, index) => {
    const allowed = POSTURE_CHECKLIST[finding.view];
    if (!allowed.includes(finding.deviation)) {
      errors.push({
        path: `findings.${index}.deviation`,
        message: `${finding.deviation} is not in the checklist of the view ${finding.view}`,
      });
    }
    const key = `${finding.view}:${finding.deviation}`;
    if (seen.has(key)) {
      errors.push({
        path: `findings.${index}`,
        message: `${finding.deviation} appears more than once in the view ${finding.view}`,
      });
    }
    seen.add(key);
  });
  return errors;
}

export function assertPostureFindings(findings: readonly PostureFinding[]): void {
  const errors = postureFindingErrors(findings);
  if (errors.length > 0) throw new ValidationError('Posture findings are invalid', errors);
}
