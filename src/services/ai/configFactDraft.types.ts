// Compile-time types only; all provider and user input still requires runtime validation.
export interface FactDraftRequest { guildId: string; userId: string; prompt: string; consent: true; kind: 'fact-schedule-draft' }
export interface FactDraftFoundation { generate(request: FactDraftRequest): Promise<{ text?: unknown }> }
export interface FactDraftInput { foundation: FactDraftFoundation; guildId: string; userId: string; message: string }
export type FactDraftResult = { status: 'ready'; time: string } | { status: 'unclear'; time: null };
