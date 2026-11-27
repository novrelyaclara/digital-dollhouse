import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyStats, sessionXp, XP_CONFIG } from '../../src/shared/catalog.ts';
import { RuleEngine } from '../../src/server/engine/engine.ts';
import { RULES, type Rule } from '../../src/server/engine/rules.ts';
import type { AnyEvent, Effect } from '../../src/server/engine/events.ts';

const engine = new RuleEngine(RULES);
const ctx = { stats: emptyStats() };

function completed(over: Partial<Extract<AnyEvent, { type: 'ACTIVITY_COMPLETED' }>['payload']> = {}): AnyEvent {
  return {
    id: 'e1', userId: 'u1', type: 'ACTIVITY_COMPLETED', idempotencyKey: 'k', causedBy: null, createdAt: '',
    payload: { activityId: 'a1', completionId: 'c1', name: 'Study', category: 'academics', durationMinutes: 60, recurring: false, occurrenceKey: 'once', day: '2026-11-27', streak: 0, ...over },
  };
}
const ruleIds = (e: AnyEvent) => engine.evaluate(e, ctx).map((m) => m.ruleId).sort();
const allEffects = (e: AnyEvent): Effect[] => engine.evaluate(e, ctx).flatMap((m) => m.effects);

describe('RuleEngine', () => {
  it('rejects duplicate rule ids', () => {
    const r: Rule = { id: 'x', version: 1, description: '', triggers: ['SLEEP_LOGGED'], then: () => [] };
    assert.throws(() => new RuleEngine([r, r]), /Duplicate rule id/);
  });

  it('classifies a ≥25-minute academic completion as a study session', () => {
    const eff = allEffects(completed());
    const emitted = eff.filter((e) => e.type === 'EMIT').map((e) => (e as Extract<Effect, { type: 'EMIT' }>).event.type);
    assert.deepEqual(emitted, ['STUDY_SESSION_COMPLETED']);
    assert.deepEqual(ruleIds(completed()), ['classify_completion']);
  });

  it('gives short study sessions half base XP and no study event', () => {
    const e = completed({ durationMinutes: 20 });
    assert.deepEqual(ruleIds(e), ['base_completion_xp', 'classify_completion']);
    const xp = allEffects(e).find((x) => x.type === 'AWARD_XP') as Extract<Effect, { type: 'AWARD_XP' }>;
    assert.equal(xp.amount, Math.round(sessionXp(20) * XP_CONFIG.shortSessionMultiplier));
    assert.ok(!allEffects(e).some((x) => x.type === 'EMIT'));
  });

  it('triggers multiple rules for a recurring fitness completion', () => {
    const e = completed({ category: 'fitness', recurring: true, streak: 4, occurrenceKey: '2026-11-27' });
    assert.deepEqual(ruleIds(e), ['classify_completion', 'consistency_progression']);
    const cons = engine.evaluate(e, ctx).find((m) => m.ruleId === 'consistency_progression')!;
    const xp = cons.effects.find((x) => x.type === 'AWARD_XP') as Extract<Effect, { type: 'AWARD_XP' }>;
    assert.equal(xp.amount, XP_CONFIG.consistencyBonus + 4 * XP_CONFIG.streakBonusPerDay);
    assert.ok(cons.effects.some((x) => x.type === 'MAX_STAT' && x.stat === 'best_streak' && x.value === 4));
  });

  it('caps the streak bonus', () => {
    const cons = engine.evaluate(completed({ recurring: true, streak: 40 }), ctx).find((m) => m.ruleId === 'consistency_progression')!;
    const xp = cons.effects.find((x) => x.type === 'AWARD_XP') as Extract<Effect, { type: 'AWARD_XP' }>;
    assert.equal(xp.amount, XP_CONFIG.consistencyBonus + XP_CONFIG.streakBonusCap * XP_CONFIG.streakBonusPerDay);
  });

  it('study progression awards academic XP and marks distinct days', () => {
    const e: AnyEvent = { id: 'e2', userId: 'u1', type: 'STUDY_SESSION_COMPLETED', idempotencyKey: 'k2', causedBy: 'e1', createdAt: '', payload: { activityId: 'a1', durationMinutes: 45, day: '2026-11-27' } };
    const eff = allEffects(e);
    assert.ok(eff.some((x) => x.type === 'AWARD_XP' && x.track === 'academic' && x.amount === 45));
    assert.ok(eff.some((x) => x.type === 'MARK_DAY' && x.stat === 'study_days'));
    assert.ok(eff.some((x) => x.type === 'INCREMENT_STAT' && x.stat === 'study_minutes' && x.by === 45));
  });

  it('sleep: only 7–9.5 hours counts as a good night, with a once-per-night XP key', () => {
    const ev = (hours: number): AnyEvent => ({ id: 's', userId: 'u', type: 'SLEEP_LOGGED', idempotencyKey: 's', causedBy: null, createdAt: '', payload: { sleepLogId: 'x', night: '2026-11-26', hours, day: '2026-11-27' } });
    assert.ok(!allEffects(ev(5)).some((x) => x.type === 'AWARD_XP'));
    const good = allEffects(ev(8)).find((x) => x.type === 'AWARD_XP') as Extract<Effect, { type: 'AWARD_XP' }>;
    assert.equal(good.dedupeKey, 'sleep:2026-11-26');
  });

  it('respects the enabled-rules set', () => {
    assert.deepEqual(engine.evaluate(completed(), ctx, new Set(['base_completion_xp'])), []);
  });

  it('rejects rules that produce invalid XP', () => {
    const bad = new RuleEngine([{ id: 'bad', version: 1, description: '', triggers: ['SLEEP_LOGGED'], then: () => [{ type: 'AWARD_XP', track: 'general', amount: -5, reason: '' }] }]);
    const ev: AnyEvent = { id: 's', userId: 'u', type: 'SLEEP_LOGGED', idempotencyKey: 's', causedBy: null, createdAt: '', payload: { sleepLogId: 'x', night: 'n', hours: 8, day: 'd' } };
    assert.throws(() => bad.evaluate(ev, ctx), /invalid XP/);
  });
});
