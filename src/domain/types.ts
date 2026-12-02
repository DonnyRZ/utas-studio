export const TARGET = 25;
export const POST_LIMIT = 500;
export type Example = { id: number; revision: number; text: string };
export type Evidence = { id: number; revision: number; quote: string };
export type Rule = { dimension: string; instruction: string; core: boolean; evidence: Evidence[]; userEdited?: boolean };
export type Profile = {
  name: string; summary: string; minEmoji: number; maxEmoji: number; maxCharacters: number;
  miniExample: string; rules: Rule[]; provisional?: boolean;
};
export type Validation = { id: number; profile: string; fits: boolean; rationale: string };
export type StyleObservation = {
  id: number; revision: number; quote: string; voice: string; relatability: string;
  perspective: string; humor: string; rhythm: string; expression: string;
};
export type BlueprintEvidenceRepair = {
  profileIndex: number; ruleIndex: number; before: Evidence[]; after: Evidence[];
};
export type Blueprint = { profiles: Profile[]; sourceCount: number; checks: Validation[];
  sources?: Example[]; observations?: StyleObservation[]; evidenceRepairs?: BlueprintEvidenceRepair[] };
export type Version = { id: number; blueprint: Blueprint };
export type StyleLibrary = { id: number; name: string; exampleCount: number; versionId: number | null; ready?: boolean };
export type StyleContext = { libraryId: number; name: string; version: Version; selectedExamples?: Example[] };
export type LibraryDetail = { library: StyleLibrary; examples: Example[]; active: Version | null; analysis: Job | null };
export type Slot = { slot: number; profile: string; angle: string; device: string };
export type Draft = Slot & { text: string };
export type Batch = {
  id: number; topic: string; targetCount: number; versionId: number; profiles: string[];
  createdAt: string; drafts: Draft[]; lastError?: string | null;
  styleLibraryId?: number | null;
  styleContext?: StyleContext | null;
};
export type HistoryEntry = Pick<Batch, 'id' | 'topic' | 'createdAt'> & { count: number };
export type Job = {
  id: string; kind: 'analyze' | 'generate' | 'replace'; status: 'queued' | 'working' | 'done' | 'failed';
  batchId: number | null; slot: number | null; phase: string; completed: number; total: number | null;
  error: string | null; result: Blueprint | null;
  libraryId?: number | null;
};
export type Studio = {
  mode: 'demo' | 'live'; examples: Example[]; active: Version | null; styles: Version;
  history: HistoryEntry[]; running: Job | null; analysis: Job | null;
  libraries?: StyleLibrary[];
};
