export type FollowUp = 'none' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export const FOLLOW_UPS: { key: FollowUp; label: string; days: number }[] = [
  { key: 'none', label: 'Never', days: 0 },
  { key: 'weekly', label: 'Weekly', days: 7 },
  { key: 'monthly', label: 'Monthly', days: 30 },
  { key: 'quarterly', label: 'Quarterly', days: 90 },
  { key: 'yearly', label: 'Yearly', days: 365 },
];

export type Circle = 'personal' | 'professional' | 'both';

export const CIRCLES: { key: Circle; label: string; color: string }[] = [
  { key: 'personal', label: 'Personal', color: '#e2445c' },
  { key: 'professional', label: 'Professional', color: '#0073ea' },
  { key: 'both', label: 'Both', color: '#784bd1' },
];
export const circleInfo = (key: string | null | undefined) => CIRCLES.find((c) => c.key === key);

/** The two separate rating systems: someone in "both" has one of each. */
export type Rating = 'personal' | 'professional';

export const RATINGS: Record<
  Rating,
  { key: Rating; label: string; score: string; icon: string; path: string; rankPath: string; question: string; recheck: string; zero: (first: string) => string; zeroDone: string; zeroButton: string; zeroState: string }
> = {
  personal: {
    key: 'personal',
    label: 'Personal',
    score: 'Closeness',
    icon: '👥',
    path: '/personal',
    rankPath: '/rank',
    question: 'Who are you closer to these days?',
    recheck: 'Just to check: who are you closer to?',
    zero: (first) => `Not close to ${first} anymore`,
    zeroDone: 'not close',
    zeroButton: 'Not close anymore (set to 0)',
    zeroState: 'Not close right now',
  },
  professional: {
    key: 'professional',
    label: 'Professional',
    score: 'Professional',
    icon: '💼',
    path: '/professional',
    rankPath: '/rank/professional',
    question: 'Who matters more to you professionally right now?',
    recheck: 'Just to check: who matters more professionally?',
    zero: (first) => `${first} doesn’t matter professionally`,
    zeroDone: 'not relevant professionally',
    zeroButton: 'Not relevant professionally (set to 0)',
    zeroState: 'Not relevant right now',
  },
};

export const CLOSENESS_LABELS =['Unset', 'Acquaintance', 'Casual', 'Friend', 'Good friend', 'Inner circle'];

export type Stage = 'lead' | 'contacted' | 'meeting' | 'proposal' | 'negotiation' | 'won' | 'lost';

/** Pipeline stages, in lifecycle order. Colors are the board's status-pill colors. */
export const STAGES: { key: Stage; label: string; color: string }[] = [
  { key: 'lead', label: 'New lead', color: '#579bfc' },
  { key: 'contacted', label: 'Contacted', color: '#a25ddc' },
  { key: 'meeting', label: 'Meeting set', color: '#fdab3d' },
  { key: 'proposal', label: 'Proposal sent', color: '#ff7575' },
  { key: 'negotiation', label: 'Negotiating', color: '#ffcb00' },
  { key: 'won', label: 'Won', color: '#00c875' },
  { key: 'lost', label: 'Lost', color: '#c4c4c4' },
];

export type Priority = 'low' | 'medium' | 'high' | 'critical';

export const PRIORITIES: { key: Priority; label: string; color: string }[] = [
  { key: 'low', label: 'Low', color: '#579bfc' },
  { key: 'medium', label: 'Medium', color: '#5559df' },
  { key: 'high', label: 'High', color: '#401694' },
  { key: 'critical', label: 'Critical ⚠', color: '#333333' },
];

export const SOURCE_LABELS: Record<string, string> = {
  phone: 'Phone contacts',
  google: 'Google / Gmail',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  facebook: 'Facebook',
  discord: 'Discord',
  manual: 'Added manually',
};

export const stageInfo = (key: string | null | undefined) => STAGES.find((s) => s.key === key);
export const priorityInfo = (key: string | null | undefined) => PRIORITIES.find((p) => p.key === key);
