export type ProfileId = 'personal' | 'work';
export type ConfidentialityLevel = 'normal' | 'restricted' | 'local_only';
export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface CalendarEvent {
  id: string;
  profileId: ProfileId;
  title: string;
  description: string;
  startAt: string;
  endAt: string;
  location: string;
  attendees: string[];
  source: 'local' | 'google';
  externalId: string | null;
  confidentiality: ConfidentialityLevel;
  createdAt: string;
  updatedAt: string;
}

export interface TaskItem {
  id: string;
  profileId: ProfileId;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: string | null;
  estimatedMinutes: number;
  tags: string[];
  confidentiality: ConfidentialityLevel;
  createdAt: string;
  updatedAt: string;
}

export interface NoteItem {
  id: string;
  profileId: ProfileId;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  confidentiality: ConfidentialityLevel;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptSegment {
  id: string;
  timestamp: string;
  speaker: string;
  text: string;
}

export interface CopilotSuggestion {
  id: string;
  createdAt: string;
  category: 'question' | 'insight' | 'alert' | 'suggested_reply';
  text: string;
}

export interface DetectedAction {
  id: string;
  type: 'event' | 'task' | 'note';
  title: string;
  details: string;
  dueAt: string | null;
  applied: boolean;
  owner?: string;
  priority?: 'high' | 'medium' | 'low';
}

export interface MeetingTopic {
  id: string;
  title: string;
  summary: string;
  keyPoints: string[];
}

export interface MeetingResolution {
  id: string;
  title: string;
  rationale: string;
  owner: string;
  deadline: string | null;
  status: 'approved' | 'pending' | 'revisit';
}

export interface MeetingIdea {
  id: string;
  title: string;
  description: string;
  author: string;
  impact: 'high' | 'medium' | 'low';
  promotedTo?: 'task' | 'note' | 'brainstorm';
}

export interface MeetingRisk {
  id: string;
  description: string;
  severity: 'high' | 'medium' | 'low';
  mitigation: string;
}

export type MeetingLens = 'general' | 'brainstorm_products' | 'executive' | 'commercial';

export interface MeetingPostData {
  meetingLens: MeetingLens;
  participants: string[];
  topics: MeetingTopic[];
  resolutions: MeetingResolution[];
  ideas: MeetingIdea[];
  risks: MeetingRisk[];
  cleanedTranscriptCount: number;
  lastProcessedAt: string | null;
  processingMode: 'live_chunks' | 'full_audio_high_precision' | 'imported_audio' | 'manual_treated';
}

export type MeetingAudioSource = 'mic' | 'room_mic' | 'meeting_pc';

export interface MeetingRecord {
  id: string;
  profileId: ProfileId;
  title: string;
  status: 'recording' | 'completed';
  audioSource: MeetingAudioSource;
  startedAt: string;
  endedAt: string | null;
  transcript: TranscriptSegment[];
  suggestions: CopilotSuggestion[];
  detectedActions: DetectedAction[];
  executiveSummary: string;
  decisions: string[];
  hasAudio: boolean;
  audioMime: string;
  postData: MeetingPostData;
  confidentiality: ConfidentialityLevel;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryItem {
  id: string;
  profileId: ProfileId;
  category: string;
  content: string;
  confidentiality: ConfidentialityLevel;
  createdAt: string;
}

export interface FileAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  actionsTaken: Array<{ tool: string; summary: string }>;
  sources?: GroundingSource[];
  createdAt: string;
}

export interface BrainstormIdea {
  id: string;
  title: string;
  description: string;
  category: string;
  impact: 'high' | 'medium' | 'low';
  effort: 'low' | 'medium' | 'high';
  pros: string[];
  cons: string[];
  status: 'idea' | 'shortlisted' | 'approved' | 'discarded';
  votes: number;
}

export interface BrainstormBoard {
  id: string;
  profileId: ProfileId;
  title: string;
  goal: string;
  summary: string;
  ideas: BrainstormIdea[];
  confidentiality: ConfidentialityLevel;
  createdAt: string;
  updatedAt: string;
}

export type DashboardWidget =
  | {
      id: string;
      type: 'kpi';
      title: string;
      value: string;
      delta?: string;
      tone?: 'cyan' | 'indigo' | 'emerald' | 'amber' | 'rose';
    }
  | {
      id: string;
      type: 'bar';
      title: string;
      items: Array<{ label: string; value: number; unit?: string }>;
    }
  | {
      id: string;
      type: 'line';
      title: string;
      items: Array<{ label: string; value: number }>;
    }
  | {
      id: string;
      type: 'donut';
      title: string;
      items: Array<{ label: string; value: number }>;
    }
  | {
      id: string;
      type: 'table';
      title: string;
      columns: string[];
      rows: string[][];
    }
  | {
      id: string;
      type: 'timeline';
      title: string;
      items: Array<{ date: string; title: string; status: 'done' | 'active' | 'planned' }>;
    };

export interface VisualDashboard {
  id: string;
  profileId: ProfileId;
  title: string;
  subtitle: string;
  summary: string;
  widgets: DashboardWidget[];
  confidentiality: ConfidentialityLevel;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  profileId: ProfileId;
  action: string;
  model: string;
  redactedCount: number;
  details: string;
  createdAt: string;
}

export interface ProfileConnectorConfig {
  enabled: boolean;
  calendarRead: boolean;
  calendarWrite: boolean;
  gmailRead: boolean;
  gmailDraft: boolean;
}

export interface AppSettings {
  geminiApiKeySet: boolean;
  chatModel: string;
  liveModel: string;
  voiceName: string;
  privacyShieldEnabled: boolean;
  customConfidentialTerms: string[];
  autoLockMinutes: number;
  workHoursStart: number;
  workHoursEnd: number;
  googleClientIdSet: boolean;
  googleClientSecretSet: boolean;
  googleConnected: boolean;
  googleEmail: string | null;
  connectors: Record<ProfileId, ProfileConnectorConfig>;
}

export interface DashboardData {
  profileId: ProfileId;
  todayEvents: CalendarEvent[];
  upcomingEvents: CalendarEvent[];
  openTasks: TaskItem[];
  recentMeetings: MeetingRecord[];
  stats: {
    todayEventsCount: number;
    openTasksCount: number;
    urgentTasksCount: number;
    meetingsCount: number;
    notesCount: number;
    privacyShieldEnabled: boolean;
    geminiConfigured: boolean;
  };
}
