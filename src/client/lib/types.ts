// DTO types are imported from the server so client and API can never drift apart.
// These are type-only imports: they are erased at build time.
export type { Activity, ActivityInput } from '../../server/services/activities.ts';
export type { RoomState, RoomObjectState, RoomAppearance } from '../../server/services/room.ts';
export type { ProcessOutcome } from '../../server/engine/processor.ts';
export type { Preferences } from '../../server/services/account.ts';
export type { Occurrence } from '../../server/services/insights.ts';
export type { SlotSuggestion, Conflict } from '../../server/services/scheduler.ts';
export type { Analysis, RecommendationAction } from '../../server/ai/analysis.ts';

import type { AccountService } from '../../server/services/account.ts';
import type { LifeService } from '../../server/services/life.ts';
import type { InsightsService } from '../../server/services/insights.ts';
import type { AvatarService } from '../../server/services/room.ts';
import type { AssistantService } from '../../server/ai/assistant.ts';
import type { ActivityService } from '../../server/services/activities.ts';

export type Me = ReturnType<AccountService['me']>;
export type Goal = ReturnType<AccountService['goals']>[number];
export type ProgressSummary = ReturnType<LifeService['summary']>;
export type Collections = ReturnType<LifeService['collections']>;
export type Quests = ReturnType<LifeService['quests']>;
export type Notification = ReturnType<LifeService['notifications']>[number];
export type DomainEventRow = ReturnType<LifeService['recentEvents']>[number];
export type SleepLog = ReturnType<LifeService['listSleep']>[number];
export type JournalEntry = ReturnType<LifeService['listJournal']>[number];
export type CalendarData = ReturnType<InsightsService['calendar']>;
export type AnalyticsData = ReturnType<InsightsService['analytics']>;
export type AvatarData = ReturnType<AvatarService['get']>;
export type Insights = ReturnType<AssistantService['insights']> & { provider: string; suggestedPrompts: string[] };
export type PendingRecommendation = ReturnType<AssistantService['pendingRecommendations']>[number];
export type ChatResult = Awaited<ReturnType<AssistantService['chat']>>;
export type ChatMessage = ReturnType<AssistantService['messages']>[number];
export type CompleteResult = ReturnType<ActivityService['complete']>;
