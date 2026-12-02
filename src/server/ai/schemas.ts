import { z } from 'zod';

const id = z.number().int();
const evidence = z.object({ id, revision: id, quote: z.string() });
const rule = z.object({ dimension: z.string(), instruction: z.string(), core: z.boolean(), evidence: z.array(evidence) });
export const profilesSchema = z.object({ profiles: z.array(z.object({
  name: z.string(), summary: z.string(), minEmoji: id, maxEmoji: id, maxCharacters: id,
  miniExample: z.string(), rules: z.array(rule),
})) });
export const observationSchema = z.object({ items: z.array(z.object({
  id, voice: z.string(), relatability: z.string(), perspective: z.string(),
  humor: z.string(), rhythm: z.string(), expression: z.string(), quote: z.string(),
})) });
export const holdoutSchema = z.object({ items: z.array(z.object({
  id, profile: z.string(), fits: z.boolean(), rationale: z.string(),
})) });
export const planSchema = z.object({ items: z.array(z.object({
  slot: id, angle: z.string(),
})) });
export const writeSchema = z.object({ items: z.array(z.object({ slot: id, text: z.string().min(1).regex(/^[^;—]*$/u) })) });
export const relevanceSchema = z.object({ items: z.array(z.object({
  slot: id, relevant: z.boolean(), evidence: z.string(), reason: z.string(),
})) });
export const colonDecisionSchema = z.object({ ordinal: z.number().int().positive(), contextQuote: z.string(),
  kind: z.enum(['dialogue', 'time', 'other']), reason: z.string() });
export const colonReviewSchema = z.object({ items: z.array(z.object({ slot: id, colons: z.array(colonDecisionSchema) })) });
export const noveltyComparisonSchema = z.object({
  referenceId: id, repeats: z.boolean(), reason: z.string(), candidateQuote: z.string(), referenceQuote: z.string(),
});
export const noveltySchema = z.object({ items: z.array(z.object({
  slot: id, batch: noveltyComparisonSchema.nullable(), nearest: noveltyComparisonSchema.nullable(),
})) });
export type NoveltyComparison = z.infer<typeof noveltyComparisonSchema>;
export type NoveltyReview = z.infer<typeof noveltySchema>['items'][number];
export const referenceSelectionSchema = z.object({ ids: z.array(id) });
export const styleFitSchema = z.object({ items: z.array(z.object({
  slot: id, fits: z.boolean(), coherent: z.boolean(), original: z.boolean(),
  reason: z.string(), draftQuote: z.string(), sourceId: id, sourceQuote: z.string(),
  peerSlot: id.nullable(), peerQuote: z.string(),
})) });
