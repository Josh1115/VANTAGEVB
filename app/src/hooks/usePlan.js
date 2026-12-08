import { useAuth } from '../contexts/AuthContext';
import { PASSES_ENABLED } from '../constants';
import { activePasses, PASS_MATCH_LIMIT, teamLimit } from '../utils/seasonPasses';
import { PLAN_TEAMS, PLAN_PRICES, PLAN_LABELS, TRIAL_MATCH_LIMIT, PLAN_TIER, resolvePlanFromProfile, matchesLockedForProfile, isBiggerPlan } from '../utils/planLimits';

export { PLAN_TEAMS, PLAN_PRICES, PLAN_LABELS, TRIAL_MATCH_LIMIT, PLAN_TIER, resolvePlanFromProfile, isBiggerPlan };

export function usePlan() {
  const { profile, passes } = useAuth();
  // hasPackage: master, trial or a package. A coach with only Season Passes counts as
  // active too, but has no package (plan stays 'inactive', teamsAllowed 0).
  const { plan, isActive: hasPackage, isMaster, teamsAllowed, matchLimit: planMatchLimit, isExpired, expiresAt } = resolvePlanFromProfile(profile);
  const hasPass = PASSES_ENABLED && activePasses(passes).length > 0;
  const isActive = hasPackage || hasPass;
  const matchLimit = !hasPackage && hasPass ? PASS_MATCH_LIMIT : planMatchLimit;
  const tier = PLAN_TIER[plan] ?? 0;

  // Accepts a numeric tier (1/2/3) or a string alias:
  //   'active' | 'core' → 1 (any non-inactive plan, including trial)
  //   'paid'            → 2 (purchased plan)
  //   'master'          → 3
  const TIER_ALIAS = { active: 1, core: 1, paid: 2, master: 3 };
  function has(required = 1) {
    const t = typeof required === 'string' ? (TIER_ALIAS[required] ?? 1) : required;
    return tier >= t;
  }

  // Days until expiry — positive integer if expiring in future, null otherwise
  const daysUntilExpiry = (!isExpired && expiresAt)
    ? Math.ceil((expiresAt - new Date()) / (1000 * 60 * 60 * 24))
    : null;

  return { plan, isActive, hasPackage, hasPass, isMaster, teamsAllowed, teamLimit: PASSES_ENABLED ? teamLimit(profile, passes) : teamsAllowed, matchLimit, matchesLocked: matchesLockedForProfile(profile), tier, has, expiresAt: isExpired ? null : expiresAt, daysUntilExpiry };
}
