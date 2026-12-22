# Settle

[English](./README.md) | [繁體中文](./README.zh-TW.md)

Execution validity for changing systems.

Settle keeps asynchronous results valid as their causal inputs change.

> **Completion does not imply settlement.**

An execution may finish successfully after the state that created it has already
changed.

When that happens, the execution is complete — but its result may no longer be
causally eligible to affect observable state.

Settle tracks causal state, execution identity, supersession, causal commit
eligibility, reuse, and settlement so obsolete results cannot become current
observable state.

Published as:

```bash
npm install @signal-kernel/settle
```

> `@signal-kernel/settle` is currently experimental and not yet published as a
> stable package.

---

## Why Settle?

Consider a long-running operation:

```text
revision 1
    |
    v
execution A#1 starts
```

Before it finishes, the input changes:

```text
revision 1
    |
    v
execution A#1 ------------------------>
             |
             |
        revision 2
             |
             v
        execution A#2
```

Now A#1 finishes first.

The Promise resolved successfully.

But that does not answer the important question:

> **Does the result still belong to the current state?**

If A#1 was created from revision 1 while the system is already on revision 2,
its result may no longer be allowed to affect observable state.

```text
A#1 completes
    |
    v
superseded
    |
    v
commit rejected
```

A#2 may later finish:

```text
A#2 completes
    |
    v
still current
    |
    v
commit accepted
```

Settle exists to make that distinction explicit.

---

## Core idea

Settle treats these as different states:

```text
completed != committed
completed != settled
cancelled != superseded
resolved  != accepted
```

Execution completion answers:

> Did the operation finish?

Causal commit eligibility answers:

> Is its result still allowed to affect current state?

Settlement answers:

> Does the currently observable state represent the current causal state?

These are different questions.

---

## What Settle owns

Settle is concerned with execution validity.

It answers questions such as:

* Which causal state created this execution?
* Is this execution still current?
* Has it been superseded?
* Does this application-submitted result still have authority to commit?
* Can an existing settled result still be reused?
* Which accepted results have been invalidated?
* Which required validity obligations remain unsatisfied?
* Has the current observable state settled?

Its core semantic vocabulary includes:

```text
causal state
revision
execution identity
invalidation
supersession
causal commit eligibility
selective reuse
recomputation
settlement
snapshot continuity
```

---

## What Settle does not own

Settle is **not a workflow engine**.

It does not decide:

* which candidate is better, correct, or worth submitting
* how to interpret a domain score or model confidence
* what task runs next
* how workflow nodes connect
* when a task should retry
* where a task executes
* how workers are allocated
* how jobs are queued
* how branches join
* how workflow durability is implemented

Settle is not:

* a scheduler
* a task queue
* an agent framework
* a workflow DSL
* a retry system
* a worker runtime
* a durable execution platform
* a database
* a distributed coordination system

Your existing execution host still decides what runs and when.

> **Your application decides what is acceptable.
> Your execution host decides what runs.
> Settle decides whether a submitted result still counts.**

---

## Designed to sit below existing execution hosts

Settle is intended to work underneath existing orchestration systems rather
than replace them.

```text
┌───────────────────────────────────────┐
│ Existing execution host               │
│                                       │
│ LangGraph                             │
│ Inngest                               │
│ Temporal                              │
│ custom agent runtime                  │
│ background worker                     │
│ plain async application               │
└───────────────────┬───────────────────┘
                    |
                    | executes work
                    v
             ┌──────────────┐
             │    Settle    │
             │              │
             │ causal state │
             │ execution ID │
             │ validity     │
             │ supersession │
             │ commit       │
             │ settlement   │
             └──────┬───────┘
                    |
                    v
          signal-kernel primitives
```

The host owns:

```text
WHEN
WHERE
WHAT
WHAT NEXT
HOW TO RETRY
HOW TO RESUME
```

Settle owns:

```text
STILL VALID?
```

---

## Settlement is not Promise settlement

JavaScript already uses the word `settled` for Promises.

For a Promise:

```text
fulfilled
or
rejected
```

means the Promise has settled.

Settle uses a stronger meaning.

A system is settled when:

> **All accepted observable results remain causally eligible for the current
> causal state, and no required validity obligation remains unsatisfied or
> capable of changing that observable state.**

Settlement does not certify that those results are factually correct, optimal,
or high quality. Domain acceptance remains application-owned.

That does not require every physical operation to stop.

For example:

```text
old execution A#1 ---------------------------->
                       superseded

new execution A#2 ----------> committed
```

A#1 may still be running.

If A#1 has permanently lost commit authority, its eventual result cannot change
current observable state.

The system may therefore already be settled.

> **Settlement is an observable-validity property, not an
> absence-of-running-work property.**

---

## Cancellation is not correctness

Settle separates cancellation from result validity.

Some operations can be cancelled.

Some cannot.

Some only support best-effort cancellation.

For correctness, Settle must not depend on cancellation succeeding.

```text
execution A#1 starts

revision changes

A#1 becomes superseded

cancel(A#1)
    |
    +-- succeeds
    |
    `-- fails / unsupported
```

In either case:

```text
A#1 loses commit authority
```

If A#1 later resolves, its result is rejected.

Therefore:

```text
cancellation
    =
resource management
```

while:

```text
causal commit validation
    =
stale-result correctness
```

---

## Selective reuse

A changing input does not imply that all previous work becomes invalid.

Consider:

```text
A changes

B depends on A
C does not depend on A
```

Then:

```text
B
-> invalidated
-> recomputed

C
-> remains valid
-> reused
```

Settle preserves fine-grained reuse rather than treating every update as a full
workflow restart.

This is one reason Settle is built on signal-kernel primitives.

---

## Execution identity

Settle distinguishes logically separate executions.

Conceptually:

```text
A#12
A#13
A#14
```

Each execution may carry enough causal information to determine:

* what state created it
* whether it remains current
* whether another execution superseded it
* whether an application-submitted result retains causal commit eligibility
* how it appears in traces

Execution identity is a correctness concept.

It is not necessarily a globally unique workflow or distributed-job ID.

---

## Commit authority

Producing a value does not imply permission to expose it.

Conceptually:

```text
execution starts
      |
captures causal state
      |
performs work
      |
produces candidate result
      |
      v
validate current causal authority
      |
  ┌───┴─────────┐
  │             │
current     superseded
  │             │
  v             v
commit        reject
```

An execution may lose commit authority because of:

* a newer causal revision
* dependency invalidation
* explicit invalidation
* runtime disposal
* restore boundaries
* application-declared causal invalidation

The public API for commit authority is still experimental.

The invariant is not.

---

## Conceptual API

The final API is not frozen.

The implemented Phase 8 surface is intentionally small:

```ts
import { createSettler } from "@signal-kernel/settle";

const settler = createSettler<Input, Candidate>();
const revision = settler.receive(input);
const execution = settler.associateExecution(revision, {
  requiredForSettlement: true,
});
const settlement = settler.settle(revision);

// The host owns and performs any application work.
const candidate = await hostWork();

// Completion alone changes no observable Settle state.
const submission = execution.submit(candidate);
const output = settler.emit();

const outcome = await settlement;

if (outcome.status === "settled") {
  // This revision has no unsatisfied required obligations.
}
```

Reactive resources add selective invalidation without transferring execution
ownership to Settle:

```ts
const settler = createSettler<State>();

const b = settler.resource({
  input: (state) => state.a,
  run: async (input, context) => hostWork(input, context.signal),
});

const revision = settler.receive(state);

if (b.required(revision)) {
  // The host explicitly decides to start this application work.
  await b.run(revision);
}

const outcome = await settler.settle(revision);
const result = b.valueFor(revision);
if (outcome.status === "settled" && result.status === "valid") {
  act(result.value);
}
```

`resource()` uses signal-kernel dependency tracking and a manual
`@signal-kernel/async-runtime` resource. `receive()` only evaluates reactive
validity; it never calls the descriptor's `run` callback. A changed selected
input creates one revision-scoped obligation. An unchanged selected input
reuses its committed output without host execution.

By default, two selected inputs are the same when both are JSON values with equal content (object key order does not matter), or when they are the same reference. Non-JSON values such as `Map`, `Date` or class instances, and objects containing `undefined` properties, are compared by reference only. To keep an object compared by content, use `null` or omit optional fields instead of setting them to `undefined`. Pass `equals` to define a different rule.

While a resource is invalid, `emit()` does not expose its previous result.
That validity state is reactive, so dependent resource selectors are also
invalidated. A successful host-started `run(revision)` atomically validates the
revision, exposes the new result, propagates downstream validity, and satisfies
the corresponding obligation. A late result from a superseded revision cannot
become observable.

`emit()` reads the current result, and dependent selectors use it to track that
result. It is not bound to a revision: once a newer revision arrives, it may
return nothing or the newer revision's result. Before acting on the result for
a specific revision, read it with `valueFor(revision)`:

- `{ status: "valid", value }`: the revision is the latest and the result
  belongs to it, including a result reused because its input did not change.
- `{ status: "required" }`: the revision is the latest, but the resource has
  not produced a result for it yet.
- `{ status: "superseded", supersededBy }`: a newer revision exists, even if
  this resource's result did not change. Read again with `supersededBy`; this
  does not run the resource again.
- `{ status: "disposed" }`: the settler was disposed.

`valueFor` is synchronous. Check the result and act on it in the same
synchronous step, with no `await` in between, so that no newer revision can
arrive between the check and the action.

Settlement remains scoped to the selected revision:

```ts
const firstRevision = settler.receive(firstInput);
const firstExecution = settler.associateExecution(firstRevision);
settler.require(firstRevision);
const firstSettlement = settler.settle(firstRevision);

const secondRevision = settler.receive(secondInput);

await firstSettlement;
// { status: "superseded", revision: firstRevision, supersededBy: secondRevision }

firstExecution.submit(lateCandidate);
// { status: "rejected", reason: "superseded", ... }
```

The revision representation is opaque. Callers pass the identity returned by
`receive()` back to revision-scoped operations rather than inspecting it.
Revisions belong to one settler. Foreign revisions cause `require`,
`associateExecution`, and resource `valueFor` to throw
`SettlementRevisionError`; `settle` and resource `run` reject with that error
before any execution authority is created.

`require()` records a validity condition before settlement evaluation. The
returned handle's `satisfy()` operation is idempotent and only reports that the
condition now holds; it does not contain or invoke application work. Activity
that is not registered as required does not block settlement.

`associateExecution(revision)` creates a distinct opaque execution identity
bound to that revision. Candidate submission exists only on this association,
so callers do not assemble or repeat provenance fields. For externally
performed work, `submit(candidate)` exposes the completed candidate through
`settler.emit()`; resource completion follows the same causal validation and
commit contract through its own handle. Settle does not inspect candidate
scores, confidence, or other domain content.

Passing `{ requiredForSettlement: true }` registers an execution-associated
obligation before settlement evaluation. It exposes no manual `satisfy()`
operation: a causally eligible `submit(candidate)` commits the candidate and
satisfies that obligation in the same synchronous state transition. A rejected
submission does neither. Executions without this option remain optional and do
not block settlement.

Phase 4 permanently revokes an older execution's commit authority when a newer
revision arrives. Its eventual physical completion does not delay the
`superseded` outcome, and a late candidate cannot replace observable state.

Phase 5 closes the minimum causal-validation-and-commit contract. Submission
and `receive()` share one synchronous ordering boundary: either the candidate
commits first for its revision, or the newer revision wins and the stale
candidate is rejected without becoming observable. The interface exposes no
reusable commit authorization between validation and commit.

Phase 6 preserves fine-grained reactive reuse. Settle identifies which
resources require current results and keeps settlement pending; the host still
chooses whether and when to call each required resource's `run(revision)`.

The important part is what is **not** here.

Settle should not evolve toward APIs such as:

```ts
defineWorkflow(...)
addNode(...)
addEdge(...)
branch(...)
join(...)
schedule(...)
retry(...)
```

Those are orchestration concerns.

---

## Errors, cancellation, and disposal

A current required resource failure rejects both its `run(revision)` Promise
and waiting `settle(revision)` Promises with `SettlementExecutionError`. The
error preserves the original `cause`, execution identity, and causal revision.
The resource remains required and its failed candidate never becomes observable.

Handle both Promises when starting work and waiting for settlement together:

```ts
import { SettlementExecutionError } from "@signal-kernel/settle";

try {
  await Promise.all([
    resource.run(revision),
    settler.settle(revision),
  ]);
} catch (error) {
  if (!(error instanceof SettlementExecutionError)) throw error;
  // The host decides whether to retry, use a fallback, or receive new input.
}
```

Settle never retries automatically. An explicit host retry clears that
resource's recorded failure when it starts. After a successful retry, a new
`settle(revision)` call can fulfill; previously rejected Promises remain
rejected. Other required resources and their failures remain independent.

Failure relevance is checked when Settle observes execution completion. A
superseded revision's late rejection cannot replace its `superseded` outcome.
If failure was already reported before new input arrived, that rejected
settlement Promise keeps its original error. Replaced attempts and results
whose selected inputs changed within the same revision do not fail current
settlement. A resource's recorded failure is also removed when its selected
input changes or its committed result becomes reusable.

`settler.dispose()` permanently revokes commit authority, rejects pending
settlement with `SettlerDisposedError`, requests async-runtime cancellation,
and releases internal reactive dependencies. Disposal is idempotent. Even if
host work ignores cancellation, its late result cannot commit. An existing
execution's submission or pending resource completion reports
`{ status: "rejected", reason: "disposed", ... }` after disposal.

After disposal, new `receive`, `require`, `associateExecution`, and `resource`
calls throw `SettlerDisposedError`; new resource `run` calls reject with that
error. Read operations retain the last committed state and validity flags.
Already completed settlement Promises keep their results. New settlement
calls for an already superseded revision still report `superseded`; calls for
the disposed authoritative revision reject, even if an earlier operation
settled it.

Cancellation uses async-runtime's existing lifecycle and does not determine
causal eligibility. A new revision requests cancellation of its predecessor's
resource execution, but neither supersession nor disposal waits for physical
completion.

### Resource run outcomes

Every fulfilled `resource.run(revision)` returns a `ResourceRunOutcome` with the
original revision. Check `status` explicitly when migrating from 0.2.0. All
outcomes are truthy, including the cases that previously returned `undefined`.

| Status | Meaning |
| --- | --- |
| `skipped` | No work was required. No callback, execution identity, or execution trace. |
| `committed` | This execution committed, even if the candidate value itself was `undefined`. |
| `rejected` | Check `reason`. The attempt did not commit. |

A superseded revision always yields `reason: "superseded"` and `supersededBy`,
even when already satisfied. No application work starts for an old revision.
A same-revision replacement, changed dependency at completion, or result that
is no longer required yields `"revoked"`. Disposal during work yields `"disposed"`.
Committed and rejected outcomes carry the attempt's `execution` identity.

```ts
const attempt = await resource.run(revision)
if (attempt.status === "rejected") return
const current = resource.valueFor(revision)
if (current.status === "valid") use(current.value)
```

This example accepts a reusable value after a skip. A revoked attempt can
leave the resource required or already valid. Check `valueFor` before using
a result, and use `settle` to wait for the whole revision. A rejected outcome
is a fulfilled Promise. Relevant execution errors still reject the Promise.

Externally performed work associated with `associateExecution` remains
host-owned: the host handles its execution errors and explicitly submits
accepted results. The handle does not introduce a separate failure-reporting
or retry mechanism.

---

## Lifecycle

The implemented lifecycle includes these observation methods:

```ts
type Settler<Input, Output, Revision> = {
  receive(input: Input): Revision;

  settle(revision: Revision): Promise<SettlementOutcome<Revision>>;

  emit(): Output;

  inspect(): SettlementInspection;

  snapshot(): SettlementSnapshot;

  restore(snapshot: unknown): RestoredSettlement<Output>;

  trace(): readonly SettlementTraceEvent[];

  subscribe(
    listener: (event: SettlementTraceEvent) => void,
  ): () => void;

  dispose(): void;
};
```

This abbreviated interface remains experimental; resource and execution
association methods are described above.

The implementation will be driven by demonstrated behavior rather than API
surface growth.

---

## Snapshot and restore

Snapshots use `@signal-kernel/snapshot` directly for graph compatibility,
JSON validation, capture, transfer, and restore. Settle adds the validity state
needed to reuse results and reconstruct unsatisfied obligations.

Opt in with an explicit settlement definition and stable resource IDs:

```ts
import { createSettler } from "@signal-kernel/settle";
import { decodeJsonSnapshot, encodeJsonSnapshot } from "@signal-kernel/snapshot";

const definition = { id: "search-session", version: "1" };

function createSession() {
  const settler = createSettler<{ query: string }>({ definition });
  const result = settler.resource({
    id: "search-result",
    input: (state) => state.query,
    run: async (query, context) => hostSearch(query, context.signal),
  });
  return { settler, result };
}

const source = createSession();
const revision = source.settler.receive({ query: "reactive systems" });
await source.result.run(revision);
await source.settler.settle(revision);

const serialized = encodeJsonSnapshot(source.settler.snapshot());
const target = createSession();
const restored = target.settler.restore(decodeJsonSnapshot(serialized));

if (target.result.required(restored.revision)) {
  // Only the host starts any work still required after restore.
  await target.result.run(restored.revision);
}
await target.settler.settle(restored.revision);
```

`snapshot()` captures the authoritative input, eligible committed results,
resource causal input keys, and counts of unsatisfied manual and required
execution obligations. Pending Promises, controllers, callbacks, live errors,
execution handles, and runtime references are omitted. Invalid resource
results and manually committed results from superseded revisions are not
restored as current results. Application input, reusable results, and reusable
resource input keys must be JSON-compatible; unsupported live payloads cause
`SettlementSnapshotError` instead of being silently dropped.

`restore(document)` accepts a new instance that has not received input and has
the same definition ID, version, and resource ID set. Register resources before
restoring. Invalid documents and incompatible identities are rejected before
initializing the target. The returned `revision` and all live handles belong
only to that instance. Resource registration order does not determine restore
identity or downstream validity propagation.

Restore uses the same default input equality as live evaluation, comparing transferred inputs with the new selector values. An explicit `equals` comparator remains authoritative. If a selector reads changed dependencies
outside the restored input, its result becomes required rather than reused.
Selectors and comparators must be pure.
Internal propagation stabilizes before settlement is evaluated, without invoking application work.

Restore also returns separate host handles for omitted non-resource work:

```ts
for (const condition of restored.manualObligations) {
  // The host verifies the corresponding external validity condition.
  condition.satisfy();
}

for (const obligation of restored.executionObligations) {
  const execution = obligation.associateExecution();
  const candidate = await hostWork();
  execution.submit(candidate);
}
```

Manual handles are idempotent. An execution obligation's
`associateExecution()` returns its new revision-bound handle idempotently and
exposes no manual `satisfy()` path. Association alone does not unblock
settlement; only an eligible candidate commit does. Capture does not cancel
the source instance, and its later completions cannot affect restored state.
The application is responsible for assigning any domain meaning to anonymous
manual or execution obligations; Settle does not serialize or infer work.

`createSettler({ definition, now })` accepts an optional clock for reproducible
snapshot timestamps. Snapshot definition and resource identities remain
stable while live causal revision and execution identities are reconstructed
per instance. This does not by itself certify Temporal Workflow replay safety;
host-specific replay validation remains part of interoperability work.

---

## Restore isolation

Restoring a snapshot creates a new live runtime.

```text
runtime A
   |
snapshot
   |
   +----------> runtime B
   |
   `----------> runtime C
```

B and C may share serialized history.

They must not share:

* signals
* pending executions
* subscriptions
* AbortControllers
* mutable runtime objects

Late work from A must not be able to commit into B or C.

---

## Traceability

Execution validity is observable through `trace()`, `inspect()`, and
`subscribe(listener)`:

```ts
const unsubscribe = settler.subscribe((event) => {
  console.log(event.sequence, event.subject, event.type, event.reason);
});

const events = settler.trace(); // Frozen history snapshot; no live array.
const state = settler.inspect(); // Frozen metadata; no candidate payload or handles.
console.log(state.revisionId, state.obligations, state.resources);

unsubscribe(); // Idempotent; does not discard trace history.
```

Events carry `version: 1`, an event ID, sequence, timestamp, subject, and causal
revision identity/ID. Execution events include execution identity/ID; settlement
operations have separate `settlementId` values. Supersession links carry opaque
identities and readable IDs. Resource IDs use descriptor IDs when provided,
otherwise deterministic, collision-free local IDs. All readable IDs are
instance-local correlation data, not transferable commit authority.

`completed` reports a produced candidate, not commit or domain acceptance. For
manual handles, submission is the host's completion report; Settle cannot observe
when external work actually started or finished. `cancelled` records an abort
request, not physical termination. Late completion can therefore be rejected.

Rejection distinguishes `stale-revision`, `revoked-authority` (a replaced attempt
or changed resource input), and `disposed`. Foreign revision requests report
`provenance-mismatch` before execution association. Operational errors are
`failed`, not quality rejection. Resource invalidation, reuse, and recomputation
events explain their cause; none schedules application work.

Subscriptions receive only future events. Notifications are synchronous and
ordered, after the complete state transition including commit, validity
propagation, and obligation updates. Reentrant listener operations append later
notifications and cannot interrupt validation/commit. Observer exceptions are
isolated and ignored; observers must handle their own reporting failures. An
event describes its recorded transition, but a read inside a listener can see
newer state from an earlier listener. Subscriptions can observe late events
after disposal and should be explicitly unsubscribed when no longer needed.

`inspect()` reports the current revision, disposal state, unsatisfied obligation
counts, resources, and last manual-commit provenance. Reused resources retain
their producing revision/execution metadata. It exposes neither candidate data
nor satisfaction/submission methods, and never freezes caller-owned payloads.

Trace IDs and ordering are deterministic per instance. Timestamps use `now()`
when supplied, otherwise the event sequence as logical time (not wall-clock
milliseconds). An injected clock must be pure, synchronous, and finite-valued;
the same option still feeds snapshot's native clock. Snapshots do not persist
trace history or listeners. Restore creates fresh local provenance and reports
reusable restored state without recovering source execution authority.

The current instance retains its full trace in memory; bounded retention and
persistence are not implemented. Envelopes are versioned, while a comprehensive
taxonomy remains experimental until host validation.

Broader candidate trace concepts include:

```text
started
completed
invalidated
pending
resolved
cancelled
reused
recomputed
superseded
rejected
committed
restored
settled
```

Important distinctions include:

```text
completed != committed
resolved  != accepted
cancelled != superseded
```

The implemented trace can answer:

* Which execution produced this result?
* Which causal revision created it?
* Why was the result rejected?
* Why was previous work reused?
* What caused recomputation?
* Which execution superseded another?
* When did current state become settled?

Settle owns the semantic trace contract.

It does not own:

* trace persistence
* dashboards
* LangSmith
* OpenTelemetry exporters

---

## Host interoperability

Phase 10 runnable references are available in [examples](./examples/README.md),
with [validation evidence and explicit limits](./docs/phase-10-validation.md).
They exercise plain async, real LangGraph checkpoints, Inngest's SDK test engine,
and Temporal's Activity-local seam. Browser smoke runs the built public exports
in real Chromium. This is not a production adapter or Workflow replay claim.

Interoperability with existing execution hosts is a core validation strategy.

The goal is **not** to turn Settle into an adapter framework.

The goal is to prove that the same validity semantics survive different
execution models.

Current validation order:

```text
1. Plain async
2. LangGraph
3. Inngest
4. Temporal
```

---

## Plain async

The first Settle-native example should require no workflow engine.

```text
revision 1
  -> A#1 starts

revision 2 arrives
  -> A#1 superseded
  -> A#2 starts

A#1 completes
  -> rejected

A#2 completes
  -> committed

current state
  -> settled
```

This establishes the minimum abstraction.

If Settle cannot explain this case independently, it is not ready to integrate
with larger runtimes.

---

## LangGraph

LangGraph is the first real workflow-host validation target.

The intended ownership boundary is:

```text
LangGraph
  |
  |- graph topology
  |- node scheduling
  |- threads
  |- checkpoint policy
  |
  v
LangGraph node
  |
  v
Settle
  |
  |- validity
  |- invalidation
  |- supersession
  |- commit
  `- settlement
```

Settle does not own LangGraph routing.

LangGraph durable state may contain serialized Settle state.

It should never contain a live Settle instance.

Existing validation work lives in:

```text
reactive-correction-graph
```

---

## Inngest

Inngest provides a different execution model with durable step boundaries and
host-owned retry and step-result reuse.

Settle should therefore work through serialized continuity rather than assuming
a continuously alive runtime.

Conceptually:

```text
Inngest step
    |
restore Settle state
    |
receive input
    |
run application work
    |
settle
    |
return output + snapshot
```

Settle must not duplicate:

* Inngest retries
* durable step scheduling
* step memoization

The integration exists to validate compatibility, not to import Inngest
semantics into Settle.

---

## Temporal

Temporal is the strongest initial interoperability stress test.

Temporal introduces additional requirements around durable execution and
deterministic replay.

Settle must therefore avoid hidden nondeterministic correctness dependencies.

Conceptually, one integration may look like:

```text
Temporal Workflow
       |
       v
    Activity
       |
       v
     Settle
```

A stronger future integration may allow deterministic Settle validity state to
participate directly in workflow decisions.

For example:

```text
revision 12
    |
Activity A#12 scheduled
    |
revision 13 arrives
    |
A#12 superseded
    |
A#12 completes
    |
result delivered
    |
Settle rejects obsolete result
```

Temporal still owns durable execution.

Settle owns result validity.

A production Temporal adapter is not a requirement for the first experimental
release.

---

## Integration package policy

Initial host integrations should remain examples:

```text
examples/
  plain-async/
  langgraph/
  inngest/
  temporal/
```

Do not assume the project needs packages such as:

```text
@signal-kernel/settle-langgraph
@signal-kernel/settle-inngest
@signal-kernel/settle-temporal
```

Adapters should only become packages if real integration experience reveals
substantial reusable logic.

Thin host glue is preferred.

If every host requires a large adapter, that is evidence the Settle abstraction
may be wrong.

---

## Reference application

[`reactive-correction-graph`](https://github.com/Luciano0322/reactive-correction-graph)
is the primary real-world validation project for Settle.

It demonstrates execution-validity behavior inside an AI workflow, including:

* selective recomputation
* reuse of unaffected work
* stale-result rejection
* superseded asynchronous execution
* snapshot continuity
* restored-session isolation
* multi-agent boundaries
* LangGraph integration

The project remains application-specific.

Settle must not depend on:

```text
Agent
LLM
FactCheck
Writer
Correction
LangGraph
```

concepts.

The reference application exists as evidence for the abstraction, not as its
domain model.

---

## Relationship to signal-kernel

Settle is a higher-level semantic layer built on signal-kernel primitives.

Conceptually:

```text
@signal-kernel/core
        |
@signal-kernel/async-runtime
        |
@signal-kernel/snapshot
        |
@signal-kernel/settle
        |
application
```

The layers have different responsibilities.

### `@signal-kernel/core`

Owns fine-grained reactive dependency tracking.

### `@signal-kernel/async-runtime`

Owns asynchronous reactive execution primitives.

### `@signal-kernel/snapshot`

Owns serializable runtime continuity primitives.

### `@signal-kernel/settle`

Owns higher-level execution-validity and settlement semantics.

Lower-level packages must not depend on Settle.

---

## Design constraints

Settle should remain:

* framework-neutral
* domain-neutral
* ESM-first
* browser-compatible
* Node-compatible
* worker-compatible
* SSR-safe
* serializable where continuity requires it
* deterministic where host execution requires it

Settle core must not depend on:

* LangGraph
* Inngest
* Temporal
* React
* Vue
* DOM APIs
* Node-only infrastructure
* LLM providers
* correction-domain code

---

## Determinism

Settle should be capable of deterministic operation.

Correctness should not depend on hidden calls to:

```ts
Date.now()
Math.random()
crypto.randomUUID()
```

Clock, ID generation, or similar host-sensitive capabilities should be
injectable or deterministically derived when necessary.

This is particularly important for replay-based execution systems.

---

## Experimental status

Settle is currently under active design.

The following areas are intentionally not frozen:

* execution registration API
* causal revision representation
* public commit-authority API
* inspection contract
* trace taxonomy
* snapshot wrapper API
* host integration helpers
* error types

The project will prefer:

```text
small semantics
+
strong invariants
+
multiple external validations
```

over:

```text
large API surface
+
speculative flexibility
```

---

## Initial validation goals

Before an experimental `0.1.0` release, Settle should demonstrate:

* superseded executions cannot commit
* cancellation is not required for stale-result safety
* current executions can commit
* unaffected settled work can be reused
* selective recomputation works
* settlement can occur while obsolete physical work still runs
* snapshots restore compatible validity state
* pending work is reconstructed rather than serialized
* pre-restore work cannot mutate restored state
* restored runtimes remain isolated
* disposal removes commit authority
* trace semantics remain coherent
* plain async usage works
* LangGraph integration works
* Inngest interoperability is validated
* Temporal has a safe integration boundary

---

## Non-goals

Settle does not aim to become:

* Temporal
* Inngest
* LangGraph
* Airflow
* a new agent framework
* a distributed scheduler
* a job queue
* a persistence platform

The project should remain focused on one question:

> **When causal state changes while work is executing, which results still
> count?**

---

## Project direction

The architectural test for Settle is not:

> Can Settle execute every type of workflow?

It is:

> **Can systems with very different execution models use the same validity
> semantics to decide whether asynchronous work still represents the current
> world?**

If that remains true across plain async code, LangGraph, Inngest, Temporal, and
other execution hosts, then Settle is doing its job.

---

## Development and releases

The repository uses pnpm, GitHub Actions, and Changesets. Releasable
consumer-visible changes should include a changeset so version and changelog
updates remain part of the reviewable history. Incomplete pre-release behavior
slices remain recorded by commits and pull requests until the minimum core is
ready for `0.1.0`.

See [TDD checklist](./docs/TDD-checklist.md) for implementation order and
[release process](./docs/RELEASING.md) for CI, Changesets, and npm publishing.
