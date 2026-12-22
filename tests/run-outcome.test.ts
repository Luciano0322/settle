import { expect, it, vi } from "vitest";
import { createSettler, SettlementExecutionError } from "@signal-kernel/settle";
import { deferred } from "./helpers/deferred.js";

it("keeps a host AbortError distinct from revocation and accepts undefined on retry", async () => {
  const settler = createSettler<string>();
  const cause = new DOMException("host timed out", "AbortError");
  let retry = false;
  const resource = settler.resource({
    input: (input) => input,
    run: async () => {
      if (!retry) throw cause;
      return undefined;
    },
  });
  const revision = settler.receive("input");
  const waiting = settler.settle(revision);
  const [run, settlement] = await Promise.allSettled([resource.run(revision), waiting]);
  if (run.status !== "rejected" || settlement.status !== "rejected") {
    throw new Error("Expected both operations to reject");
  }
  expect(run.reason).toBeInstanceOf(SettlementExecutionError);
  expect(run.reason.cause).toBe(cause);
  expect(settlement.reason).toBe(run.reason);
  expect(resource.valueFor(revision).status).toBe("required");
  expect(settler.inspect().obligations.required).toBe(1);

  retry = true;
  await expect(resource.run(revision)).resolves.toMatchObject({ status: "committed" });
  await expect(settler.settle(revision)).resolves.toMatchObject({ status: "settled" });
  expect(resource.valueFor(revision)).toStrictEqual({ status: "valid", revision, value: undefined });
});

it("skips reusable work without creating an execution or changing obligations", async () => {
  const settler = createSettler<string>();
  const run = vi.fn(async () => undefined);
  const resource = settler.resource({ input: (input) => input, run });
  const first = settler.receive("same");
  const committed = await resource.run(first);
  expect(committed.status).toBe("committed");
  expect(committed.revision).toBe(first);
  expect("execution" in committed && committed.execution).toBe(settler.inspect().resources[0]!.execution);

  const current = settler.receive("same");
  settler.require(current);
  const before = settler.inspect();
  const history = settler.trace();
  const skipped = await resource.run(current);
  expect(skipped).toStrictEqual({ status: "skipped", revision: current });
  expect(skipped.revision).toBe(current);
  expect(run).toHaveBeenCalledOnce();
  expect(settler.trace()).toEqual(history);
  expect(settler.inspect()).toEqual(before);
  expect(resource.valueFor(current)).toMatchObject({ status: "valid", value: undefined });
});

it("reports supersession before skipping an already satisfied revision", async () => {
  const settler = createSettler<string>();
  const run = vi.fn(async (input: string) => input);
  const resource = settler.resource({ input: (input) => input, run });
  const first = settler.receive("same");
  await resource.run(first);
  const next = settler.receive("same");
  const stale = await resource.run(first);
  expect(stale.revision).toBe(first);
  expect(stale).toMatchObject({ status: "rejected", reason: "superseded" });
  expect("supersededBy" in stale && stale.supersededBy).toBe(next);
  expect(run).toHaveBeenCalledOnce();
});

it("keeps the obligation pending when a replaced run finishes first", async () => {
  const settler = createSettler<string>();
  const old = deferred<string>();
  const current = deferred<string>();
  let work = old;
  const resource = settler.resource({ input: (input) => input, run: () => work.promise });
  const revision = settler.receive("input");
  const first = resource.run(revision);
  const identity = settler.inspect().resources[0]!.execution;
  expect(identity).toBeDefined();
  work = current;
  const second = resource.run(revision);
  old.resolve("obsolete");
  const outcome = await first;
  expect(outcome).toMatchObject({ status: "rejected", reason: "revoked" });
  expect(outcome.revision).toBe(revision);
  expect("execution" in outcome && outcome.execution).toBe(identity);
  expect(resource.emit()).toBeUndefined();
  expect(resource.valueFor(revision).status).toBe("required");
  expect(settler.inspect().obligations.required).toBe(1);
  current.resolve("accepted");
  await expect(second).resolves.toMatchObject({ status: "committed" });
  await expect(settler.settle(revision)).resolves.toMatchObject({ status: "settled" });
});

it("revokes a successful candidate computed for an obsolete dependency", async () => {
  const settler = createSettler<string>();
  const work = deferred<string>();
  const parent = settler.resource({ input: (input) => input, run: async (value) => value });
  const child = settler.resource({ input: () => parent.emit(), run: () => work.promise });
  const revision = settler.receive("input");
  const running = child.run(revision);
  await parent.run(revision);
  work.resolve("obsolete");
  await expect(running).resolves.toMatchObject({ status: "rejected", reason: "revoked" });
  expect(child.emit()).toBeUndefined();
  expect(child.valueFor(revision).status).toBe("required");
});

it("revokes downstream work when the previous result becomes reusable again", async () => {
  const settler = createSettler<string>();
  const late = deferred<string>();
  const parent = settler.resource({ input: (input) => input, run: async () => "same" });
  const child = settler.resource({
    input: () => parent.emit(),
    run: async (value) => value === undefined ? late.promise : "original",
  });
  const first = settler.receive("first");
  await parent.run(first);
  await child.run(first);
  const next = settler.receive("next");
  const pending = child.run(next);
  await parent.run(next);
  await expect(settler.settle(next)).resolves.toMatchObject({ status: "settled" });
  late.resolve("discarded");
  await expect(pending).resolves.toMatchObject({ status: "rejected", reason: "revoked" });
  expect(child.emit()).toBe("original");
  expect(child.valueFor(next)).toMatchObject({ status: "valid", value: "original" });
});
