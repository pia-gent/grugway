//deno-lint-ignore-file
import { Err, Ok, Result } from "../lib/core/result.ts";
import { Task } from "../lib/async/task.ts";

/**
 * Benchmarks focused on Task method chaining overhead.
 *
 * These use synchronous mapping functions to isolate the
 * cost of the Task pipeline mechanics (Promise allocation
 * and microtask scheduling) from the cost of actual async work.
 */

Deno.bench({
  name: "Task: 5-step sync .map() chain",
  group: "Chain::SyncMap",
  baseline: true,
  fn: async () => {
    const res = await Task.succeed(1)
      .map((n) => n + 1)
      .map((n) => n * 2)
      .map((n) => n + 3)
      .map((n) => n * 4)
      .map((n) => n + 5);

    if (res.isErr()) throw Error("Unreachable");
  },
});

Deno.bench({
  name: "Promise: 5-step sync .then() chain",
  group: "Chain::SyncMap",
  fn: async () => {
    const res = await Promise.resolve(Ok(1))
      .then((r) => r.map((n) => n + 1))
      .then((r) => r.map((n) => n * 2))
      .then((r) => r.map((n) => n + 3))
      .then((r) => r.map((n) => n * 4))
      .then((r) => r.map((n) => n + 5));

    if (res.isErr()) throw Error("Unreachable");
  },
});

Deno.bench({
  name: "Task: 5-step sync .andThen() chain",
  group: "Chain::SyncAndThen",
  baseline: true,
  fn: async () => {
    const double = (n: number): Result<number, never> => Ok(n * 2);
    const inc = (n: number): Result<number, string> =>
      n > 100 ? Err("too big") : Ok(n + 1);

    const res = await Task.succeed(1)
      .andThen(inc)
      .andThen(double)
      .andThen(inc)
      .andThen(double)
      .andThen(inc);

    if (res.isErr()) throw Error("Unreachable");
  },
});

Deno.bench({
  name: "Promise: 5-step sync chain (manual early-return)",
  group: "Chain::SyncAndThen",
  fn: async () => {
    const double = (n: number): Result<number, never> => Ok(n * 2);
    const inc = (n: number): Result<number, string> =>
      n > 100 ? Err("too big") : Ok(n + 1);

    const r1 = await Promise.resolve(Ok(1) as Result<number, string>);
    if (r1.isErr()) throw Error("Unreachable");
    const r2 = inc(r1.unwrap());
    if (r2.isErr()) throw Error("Unreachable");
    const r3 = double(r2.unwrap());
    if (r3.isErr()) throw Error("Unreachable");
    const r4 = inc(r3.unwrap());
    if (r4.isErr()) throw Error("Unreachable");
    const r5 = double(r4.unwrap());
    if (r5.isErr()) throw Error("Unreachable");
    const _r6 = inc(r5.unwrap());
  },
});

Deno.bench({
  name: "Task: 10-step mixed chain",
  group: "Chain::Mixed",
  baseline: true,
  fn: async () => {
    const res = await Task.succeed(1)
      .map((n) => n + 1)
      .andThen((n) => n > 0 ? Ok(n * 2) : Err("negative"))
      .map((n) => n + 3)
      .inspect((_n) => {})
      .andThen((n) => Ok(n.toString()))
      .map((s) => s.length)
      .mapErr((e) => TypeError(String(e)))
      .andThen((n) => Ok(n + 10))
      .map((n) => n * 2)
      .inspect((_n) => {});

    if (res.isErr()) throw Error("Unreachable");
  },
});

Deno.bench({
  name: "Task: 10-step mixed chain (Err short-circuit at step 2)",
  group: "Chain::ErrShortCircuit",
  baseline: true,
  fn: async () => {
    const res = await Task.succeed(-1)
      .map((n) => n + 1)
      .andThen((n) => n > 0 ? Ok(n * 2) : Err("not positive"))
      .map((n) => n + 3)
      .inspect((_n) => {})
      .andThen((n) => Ok(n.toString()))
      .map((s) => s.length)
      .mapErr((e) => TypeError(String(e)))
      .andThen((n) => Ok(n + 10))
      .map((n) => n * 2)
      .inspect((_n) => {});

    if (res.isOk()) throw Error("Unreachable");
  },
});
