import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findConflicts, freeGaps, suggestSlots } from '../../src/server/services/scheduler.ts';
import { analyze, detectIntent, recommend, respond, type AnalysisInput } from '../../src/server/ai/analysis.ts';
import { addDays } from '../../src/shared/dates.ts';

const av = { weekday: { start: '08:00', end: '22:00' }, weekend: { start: '09:00', end: '22:00' } };

describe('scheduler', () => {
  it('respects busy blocks plus a rest buffer', () => {
    const gaps = freeGaps([{ day: '2026-11-30', startTime: '09:00', durationMinutes: 60 }], '2026-11-30', [480, 1320]);
    assert.deepEqual(gaps, [[480, 525], [615, 1320]]);
  });
  it('never overcrowds a day beyond the budget', () => {
    const busy = [{ day: '2026-11-30', startTime: null, durationMinutes: 200 }];
    const slots = suggestSlots({ durationMinutes: 60, fromDay: '2026-11-30', days: 1, priority: 'medium' }, av, busy, 240);
    assert.equal(slots.length, 0);
  });
  it('prefers the requested part of the day', () => {
    const [s] = suggestSlots({ durationMinutes: 30, fromDay: '2026-11-30', days: 1, priority: 'medium', preferred: 'evening' }, av, [], 240);
    assert.equal(s!.startTime, '17:00');
  });
  it('detects overlapping timed activities', () => {
    const c = findConflicts([
      { id: 'a', name: 'A', day: 'd', startTime: '09:00', durationMinutes: 60 },
      { id: 'b', name: 'B', day: 'd', startTime: '09:30', durationMinutes: 30 },
      { id: 'c', name: 'C', day: 'd', startTime: '10:00', durationMinutes: 30 },
    ]);
    assert.equal(c.length, 1);
    assert.equal(c[0]!.b.id, 'b');
  });
});

describe('deterministic assistant', () => {
  const today = '2026-11-27';
  const base: AnalysisInput = {
    today,
    activities: [{ id: 'a', name: 'Morning run', category: 'fitness', frequency: 'daily', daysOfWeek: [], durationMinutes: 45, priority: 'medium', startTime: '07:00', startDate: '2026-11-01', endDate: null }],
    completions: [addDays(today, -2), addDays(today, -6), addDays(today, -10)].map((day) => ({ activityId: 'a', day, durationMinutes: 45, category: 'fitness' as const, hour: 7 })),
    goals: [{ title: 'Read more', category: 'reading' }],
    dailyBudgetMinutes: 240,
    sleepHours: [6, 6.5],
  };

  it('flags a struggling routine with evidence and proposes a shorter session', () => {
    const an = analyze(base);
    assert.equal(an.perActivity[0]!.status, 'struggling');
    const recs = recommend(an, base.activities);
    const shorten = recs.find((r) => r.kind === 'shorten')!;
    assert.deepEqual(shorten.action, { type: 'update_activity', activityId: 'a', patch: { durationMinutes: 25 } });
    assert.match(shorten.rationale, /3 of 13/);
  });
  it('suggests activities for goals with nothing scheduled', () => {
    const recs = recommend(analyze(base), base.activities);
    assert.ok(recs.some((r) => r.kind === 'add_activity' && r.action.type === 'create_activity' && r.action.activity.category === 'reading'));
  });
  it('detects overload and recommends rest', () => {
    const heavy = { ...base, activities: [{ ...base.activities[0]!, durationMinutes: 300 }] };
    const an = analyze(heavy);
    assert.equal(an.load.overloaded, true);
    assert.ok(recommend(an, heavy.activities).some((r) => r.kind === 'rest'));
  });
  it('routes intents and answers from data', () => {
    assert.equal(detectIntent('Why have I been missing my morning routine?'), 'routine');
    assert.equal(detectIntent('Can you help me make tomorrow more manageable?'), 'tomorrow');
    assert.equal(detectIntent('I want to start exercising three times a week'), 'exercise');
    assert.equal(detectIntent('How has my productivity changed this month?'), 'trend');
    const an = analyze(base);
    assert.match(respond('routine', an, [], 'Ed'), /Morning run/);
    assert.match(respond('sleep', an, [], 'Ed'), /6\.3 hours/);
  });
  it('handles a brand-new user', () => {
    const an = analyze({ ...base, activities: [], completions: [] });
    assert.match(respond('general', an, [], 'Ed'), /don’t have any activities yet/);
  });
});
