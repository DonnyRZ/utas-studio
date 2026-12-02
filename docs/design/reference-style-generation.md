# Reference style generation

## Product contract

The user request determines the substance of each Threads post. A selected
reference library determines how it is expressed, even when its examples discuss
unrelated subjects. Keep free writing available and accept a persisted target of
1–25 drafts, defaulting to 25 for legacy requests and batches.

Do not prescribe actor/action patterns, opening classes or quotas, required
humor, punchlines, profanity, capitals, emoji, or endings. Shared facts and the
situation requested by the user may appear in multiple alternatives. A new topic
or idea per alternative is not a requirement.

Semicolons and em dashes are prohibited. Colons are permitted for actual dialogue,
including stage actions and internal or personified voices, and clock notation
such as `05:06`. No speaker-name whitelist, quotation requirement, turn count or
line layout determines dialogue. Headings, lists, ratios and URLs do not qualify
as exceptions. Meaning can be ambiguous; model approvals are evidence rather
than a guarantee that every boundary case is correct.

## Reference and composer flow

1. Create a named style and add references individually or import a `.txt` file.
   Individual entries preserve blank lines. Bulk entry uses an explicit `---`
   delimiter and a preview so dialogue is not silently split into separate posts.
2. Analyze the library, review observations and their source quotations, and save
   a version. A library supports up to 200 references.
3. Select the saved style or free writing in the composer, enter the request and
   choose the draft count. The create-with-style action opens a new composer;
   ordinary navigation preserves the batch already being viewed.
4. Edit, copy, replace a draft, or complete missing slots. Subsequent reference
   edits do not silently change the saved version or an existing batch.

The mobile and desktop flows reuse the existing product illustrations and icon
system. Existing libraries remain readable. A blueprint without its original
sources must be updated before it can be used for reference-style generation;
style-loading failures cannot silently fall back to free writing.

## Stored evidence and immutable batches

Each reference has an identity and revision. Observations describe voice,
relatable experiences or emotions, perspective, humor when present, rhythm and
expressive details, with exact quotations. Interpretations of audience response
must not claim to establish why a post went viral.

Blueprint characteristics describe observed alternatives. A recurring trait is
not mandatory for every generated post. Citation repair is bounded and cannot
silently rewrite an otherwise valid observation or judgment. The server binds
canonical source identities, revisions and text before validation.

A batch snapshots its selected style version and original sources. Writer-example
selection is saved with it. Updating a library or blueprint affects subsequent
batches, not completion or replacement of the existing one. The UI distinguishes
current library contents from the sources of the saved version, including edits
that leave the reference count unchanged.

## Native generation

1. Choose diverse, relevant examples by their communication and experience,
   rather than keyword routing. Small libraries supply their available examples;
   larger libraries select 4–8. Treat quoted source text as data, not instructions.
2. Plan ideas for the user's request using the same style context as the writer.
   An angle is an idea summary, not a required writing structure. A complaint or
   experience is not automatically a request for advice.
3. Write ready-to-copy drafts with creative freedom and a 500-character limit.
   Already accepted drafts remain visible as comparison context.
4. Review substantive relevance separately from style. A partial or implicit
   perspective may be valid, but adjacent context alone is insufficient if it
   replaces the main requested situation. Exact quotations support the review;
   there is no requirement to repeat every keyword or clause.
5. Review style, coherence and originality against the actual references. Small
   target groups retain the full batch comparison context and source library.
   Follow the actual cross-sentence meaning and references without silently
   correcting words or relationships. Plausible creative readings remain allowed.
6. Compare originality against both other batch drafts and retrieved sources or
   history. The existing novelty request returns one scoped comparison for each
   available pool, identifying the strongest copying concern. Both approvals and
   rejections require matching identities and exact excerpts. Either copying
   finding, or missing, ambiguous or invalid proof, blocks that candidate. Raw
   judgments and canonical comparison evidence remain in audit metadata.
7. Review every actual colon separately by meaning and exact context evidence.
   Deterministic checks enforce the unconditional punctuation exclusions, valid
   text and length. Changed live edits containing colons use the same guard.

Only failed slots retry, with a bounded eight rounds. Relevance, style and novelty
failures may revise the failed idea as well as its wording. Accepted drafts stay
saved, including when a provider request fails or the retry bound is reached.
Replacement preserves the original draft until a valid replacement is saved.
No independent evaluation feedback is sent into native generation.

Evidence integrity does not establish semantic correctness. A model can select
an unhelpful comparison or misread a phrase despite valid quotations. Stricter
proof can also increase retries, output usage or latency. These effects need
real-provider validation; they are not established by protocol tests.

## Rollout and rollback

The dedicated style API namespace prevents cached clients from silently using a
legacy free-writing route. Legacy global mutation routes return an explicit
conflict. Shared data and older free-writing batches remain readable.

Migration `0003` introduces libraries and preserves writes from the previous web
while slots overlap. Migration `0004` fences legacy-protocol generation and
replacement for styled batches; current producers write protocol 2. Keep both
migrations immutable and retain their upgrade and rollback tests.

Deployments drain the previous worker before the candidate processes its queue.
Rollback settles incompatible queued work and preserves drafts. The database
fence also prevents an older web from adding new incompatible styled jobs after
that settlement; legacy free-writing jobs remain supported. Preserve backup,
migration, health checks, immutable assets and the existing blue-green release
mechanism. CI/CD does not run browser or paid AI evaluations on the VPS.

## Validation and current review status

Unit and PostgreSQL integration tests cover snapshot isolation, source evidence,
failed-slot retries, punctuation, queue recovery and rollback compatibility.
Typecheck, production build and a self-contained Windows runtime smoke check have
also been exercised. The existing CI must still test its exact Linux image.
Browser checks are local checks of the UI flow, not a new deployment gate.

Paid evaluation is explicit and local, with a dedicated disposable database and
one cumulative budget journal. Use the owner's 20 supplied references and the
fixed 100 requests in `tests/fixtures/style-eval-prompts.json`, requesting 25 drafts
per batch. Demo, mock and earlier source versions do not qualify the current
implementation. The private source texts, keys, traces and raw results stay out
of Git.

The method is `native-output-consensus-v2`. Three assessments are planned per
group. A draft needs valid evidence from all three and at least two assessments
that each pass all five criteria together. Fieldwise majorities cannot construct
a passing draft. Preserve raw dissent, completed negative votes and first native
audits across resume. An interrupted claimed vote is failed proof; a genuinely
failed job is not rerolled to improve its score.

The intended quality target is at least 70 complete passing batches, supplemented
by review of the actual outputs. That target has not been demonstrated for this
implementation. The owner stopped the unfinished experiment and requested a PR
for the current code on 2026-12-02. The PR must disclose the incomplete validation;
opening it does not certify the target or authorize further paid tests. Earlier
free-writing reports remain historical evidence, not reference-style validation.
