import { AUDIT_POLICY, consensusMatches, type AssessmentVote, type Consensus } from './consensus';

export const EVALUATION_METHOD = 'native-output-consensus-v2' as const;
export type NativeJobOutcome = { id: string; kind: 'generate'; status: 'done' | 'failed'; error: string | null; endedUtc: string };
export type DraftEvaluation = { slot: number; passed: boolean; reasons: string[]; technicalIssues: string[];
  consensus: Consensus; assessments: AssessmentVote[] };
export type BatchEvaluation = {
  promptIndex: number; topic: string; batchId: number; sourceHash: string; rows: DraftEvaluation[];
  evaluationMethod: typeof EVALUATION_METHOD; nativePipelineOnly: true; attempt: 0;
  auditComplete: true; auditCompletedUtc: string; nativeJob: NativeJobOutcome;
  auditPolicy: typeof AUDIT_POLICY;
};

/** Runtime validation prevents an assisted or incomplete historical audit from counting. */
export function isNativeReport(value: unknown): value is BatchEvaluation {
  if (!value || typeof value !== 'object') return false;
  const batch = value as Partial<BatchEvaluation>;
  const job = batch.nativeJob;
  return batch.evaluationMethod === EVALUATION_METHOD && batch.nativePipelineOnly === true && batch.attempt === 0 &&
    JSON.stringify(batch.auditPolicy) === JSON.stringify(AUDIT_POLICY) &&
    batch.auditComplete === true && typeof batch.auditCompletedUtc === 'string' && Number.isFinite(Date.parse(batch.auditCompletedUtc)) &&
    Number.isInteger(batch.promptIndex) && batch.promptIndex! >= 0 && batch.promptIndex! < 100 &&
    typeof batch.topic === 'string' && typeof batch.sourceHash === 'string' && Number.isInteger(batch.batchId) && batch.batchId! > 0 &&
    Boolean(job && typeof job.id === 'string' && job.id.length > 0 && job.kind === 'generate' &&
      (job.status === 'done' || job.status === 'failed') && (job.error === null || typeof job.error === 'string') &&
      typeof job.endedUtc === 'string' && Number.isFinite(Date.parse(job.endedUtc))) &&
    Array.isArray(batch.rows) && batch.rows.length <= 25 && batch.rows.every(row => row && Number.isInteger(row.slot) &&
      row.slot >= 1 && row.slot <= 25 && typeof row.passed === 'boolean' && Array.isArray(row.reasons) &&
      row.reasons.every(reason => typeof reason === 'string') && Array.isArray(row.technicalIssues) &&
      row.technicalIssues.every(issue => typeof issue === 'string') && consensusMatches(row.slot, row.assessments, row.consensus) &&
      row.passed === (row.consensus.passed && row.technicalIssues.length === 0)) && new Set(batch.rows.map(row => row.slot)).size === batch.rows.length;
}

export function batchPasses(batch: BatchEvaluation) {
  return isNativeReport(batch) && batch.nativeJob.status === 'done' && batch.rows.length === 25 &&
    batch.rows.every(row => row.passed && row.reasons.length === 0);
}

/** All 100 original native outcomes remain visible, including failed partial jobs. */
export function evaluationGate(batches: BatchEvaluation[], sourceHash: string, expectedPrompts: string[]) {
  const byIndex = new Map(batches.map(batch => [batch.promptIndex, batch]));
  const nativeReports = batches.filter(isNativeReport);
  const correctPopulation = expectedPrompts.length === 100 && new Set(expectedPrompts).size === 100 &&
    batches.length === 100 && nativeReports.length === 100 && byIndex.size === 100 &&
    new Set(nativeReports.map(batch => batch.nativeJob.id)).size === 100 &&
    new Set(nativeReports.map(batch => batch.batchId)).size === 100 && expectedPrompts.every((topic, index) => {
      const batch = byIndex.get(index);
      return batch?.topic === topic && batch.sourceHash === sourceHash;
    });
  const passingBatches = nativeReports.filter(batch => batch.sourceHash === sourceHash && batchPasses(batch)).length;
  return { complete: correctPopulation && passingBatches >= 70, passingBatches,
    auditedBatches: batches.length, nativeReports: nativeReports.length,
    passingDrafts: nativeReports.reduce((sum, batch) => sum + batch.rows.filter(row => row.passed).length, 0),
    targetBatches: 100, requiredPassingBatches: 70, draftsPerBatch: 25 };
}
