import type { Plan } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

/** P2-W18: the pt-BR name of a plan code ("Grátis" for `FREE`). The screens do not show the code. */
export const planLabel = (plan: Plan): string => t(`platformPlans.planName.${plan}`);
