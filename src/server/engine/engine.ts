import type { AnyEvent, Effect } from './events.ts';
import type { Rule, RuleContext } from './rules.ts';

export interface RuleMatch {
  ruleId: string;
  effects: Effect[];
}

/**
 * The pure core of the rules engine. Given an event, a context and a set of rules,
 * return the effects each matching rule wants to produce. No I/O, fully unit-testable.
 */
export class RuleEngine {
  constructor(private readonly rules: readonly Rule[]) {
    const ids = new Set<string>();
    for (const r of rules) {
      if (ids.has(r.id)) throw new Error(`Duplicate rule id: ${r.id}`);
      ids.add(r.id);
    }
  }

  evaluate(event: AnyEvent, ctx: RuleContext, enabled?: ReadonlySet<string>): RuleMatch[] {
    const matches: RuleMatch[] = [];
    for (const rule of this.rules) {
      if (enabled && !enabled.has(rule.id)) continue;
      if (!rule.triggers.includes(event.type)) continue;
      if (rule.when && !rule.when(event, ctx)) continue;
      const effects = rule.then(event, ctx);
      validateEffects(rule.id, effects);
      matches.push({ ruleId: rule.id, effects });
    }
    return matches;
  }

  list(): readonly Rule[] {
    return this.rules;
  }
}

function validateEffects(ruleId: string, effects: Effect[]): void {
  for (const e of effects) {
    if (e.type === 'AWARD_XP' && (!Number.isFinite(e.amount) || e.amount < 0)) {
      throw new Error(`Rule ${ruleId} produced invalid XP amount ${e.amount}`);
    }
    if (e.type === 'INCREMENT_STAT' && !Number.isFinite(e.by)) {
      throw new Error(`Rule ${ruleId} produced invalid stat increment`);
    }
  }
}
