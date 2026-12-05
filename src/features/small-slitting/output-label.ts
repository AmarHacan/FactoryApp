import { slittingColors as c } from '@/src/features/slitting/ui';
import { english, type Translate } from '@/src/i18n/text';
import type { SmallOutput } from './models';
import { outputStatus, type OutputStatusKind } from './small-slitting-math';

const dots: Record<OutputStatusKind, string> = {
  tolerance_waste: c.warnFg, waste: c.warnFg, in_pipe_making: c.primary, used: c.outline, available: c.ok,
};

/** Status words and dot for a strip or waste row on History and the Operation screen (FR-SSL-003, 011; DEC-046). */
export function outputLabel(output: SmallOutput, t: Translate = english): { label: string; dot: string } {
  const status = outputStatus(output, t);
  return { label: status.label, dot: dots[status.kind] };
}
