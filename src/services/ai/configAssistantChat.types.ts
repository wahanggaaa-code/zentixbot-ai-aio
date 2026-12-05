// Compile-time contracts only. These do not validate untrusted data at runtime.
export type ChatRole = 'user' | 'assistant';
export interface ChatHistoryEntry { role: ChatRole; content: string }
export interface ChatGenerationRequest {
 guildId: string;
 userId: string;
 prompt: string;
 consent: true;
 kind: 'config-chat';
}
export interface ChatGenerationResult { text?: unknown; provider?: unknown; usedFallback?: unknown }
export interface ChatFoundation { generate(request: ChatGenerationRequest): Promise<ChatGenerationResult> }
export interface ChatInput {
 foundation: ChatFoundation;
 guildId: string;
 userId: string;
 message: string;
 history: ChatHistoryEntry[];
 attachment?: string;
}
export interface FactPlanDraft { enabled?: boolean; times?: string[]; zone?: "WIB" | "WITA" | "WIT"; topics?: string }
export interface ChatResponse { answer: string; factTime: string | null; factChannel: boolean; factActivation: boolean | null; factTopic: boolean; factPlan: boolean; factPlanDraft: FactPlanDraft | null; provider: string | null; usedFallback: boolean }
