import { asInfallible, Err, Ok, type Result } from "../core/result.ts";

/**
 * @internal
 */
type ExecutorFn<T, E> = ConstructorParameters<
  typeof Promise<Result<T, E>>
>[0];

/**
 * @internal
 * Type guard for PromiseLike values
 */
function _isThenable<T>(v: T | PromiseLike<T>): v is PromiseLike<T> {
  return v != null && typeof (v as PromiseLike<T>).then === "function";
}

/**
 * This is the interface of the return value of {@linkcode Task.deferred}
 */
export interface DeferredTask<T, E> {
  task: Task<T, E>;
  succeed: (value: T) => void;
  fail: (error: E) => void;
}

/**
 * # Task<T, E>
 *
 * `Task<T, E>` is a composeable extension of `Promise<Result<T, E>>`
 *
 * It is a `Promise` sub-class, which never rejects, but always resolves.
 * Either with an `Ok<T>` or an `Err<E>`
 *
 * It supports almost the same API as {@linkcode Result} and allows for
 * the same composition patterns as {@linkcode Result}
 *
 * Furthermore, {@linkcode Tasks} exposes a few functions to ease working
 * with collections (indexed and plain `Iterable`s)
 *
 * @category Task#Basic
 */
export class Task<T, E> extends Promise<Result<T, E>> {
  private constructor(executor: ExecutorFn<T, E>) {
    super(executor);
  }

  /**
   * Prevents `.then()`, `.catch()`, `.finally()` from constructing Task
   * instances internally. This avoids unnecessary Task allocations when
   * chaining off `this` in instance methods.
   *
   * @internal
   */
  static override get [Symbol.species](): PromiseConstructor {
    return Promise;
  }

  /**
   * =======================
   *    TASK CONSTRUCTORS
   * =======================
   */

  /**
   * Use this to create a task from a `Result<T, E>` value
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { Ok, Result, Task } from "../mod.ts";
   *
   * async function produceRes(): Promise<Result<number, TypeError>> {
   *  return Ok(42);
   * }
   *
   * const task = Task.of(produceRes());
   * ```
   */
  static of<T, E>(
    value: Result<T, E> | PromiseLike<Result<T, E>>,
  ): Task<T, E> {
    if (_isThenable(value)) {
      return new Task<T, E>((resolve, reject) =>
        value.then(resolve, reject)
      );
    }
    return new Task<T, E>((resolve) => resolve(value));
  }

  /**
   * Use this to create a `Task` which always succeeds with a value `<T>`
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { Task } from "./task.ts";
   *
   * const task: Task<number, never> = Task.succeed(42);
   * ```
   */
  static succeed<T>(value: T): Task<T, never> {
    return new Task((resolve) => resolve(Ok(value)));
  }

  /**
   * Use this to create a `Task` which always fails with a value `<E>`
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { Task } from "./task.ts";
   *
   * const task: Task<never, number> = Task.fail(1);
   * ```
   */
  static fail<E>(error: E): Task<never, E> {
    return new Task((resolve) => resolve(Err(error)));
  }

  /**
   * Use this to create a deferred `Task<T, E>` which will either succeed with
   * a value of type `<T>` or fail with a value of type `<E>`
   *
   * You have to provide the generic types explicitly, otherwise `<T, E>` will
   * be inferred as `<unknown, unknown>`
   *
   * This is mostly useful when working with push-based APIs
   *
   * @category Task#Advanced
   *
   * @example
   * ```typescript
   * import { Task } from "./task.ts";
   *
   * class TimeoutError extends Error {}
   *
   * const { task, succeed, fail } = Task.deferred<number, TimeoutError>();
   *
   * const t1 = setTimeout(() => succeed(42), Math.random() * 1000);
   * const t2 = setTimeout(() => fail(new TimeoutError()), 500);
   *
   * await task
   *   .inspect(console.log)
   *   .inspectErr(console.error);
   *
   * clearTimeout(t1);
   * clearTimeout(t2);
   * ```
   */
  static deferred<T, E>(): DeferredTask<T, E> {
    let resolveBinding: (res: Result<T, E>) => void;
    const task = new Task<T, E>((resolve) => {
      resolveBinding = resolve;
    });
    const succeed = (value: T) => resolveBinding(Ok(value));
    const fail = (error: E) => resolveBinding(Err(error));

    return { task, succeed, fail };
  }

  /**
   * Use this to create a task from a function which returns a `Result<T, E>`
   * or `PromiseLike<Result<T, E>` value.
   *
   * This function should be infallible by contract.
   *
   * Use {@linkcode Task.fromFallible} if this is not the case.
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { Ok, Result, Task } from "../mod.ts";
   *
   * async function produceRes(): Promise<Result<number, TypeError>> {
   *  return Ok(42);
   * }
   *
   * const task = Task.from(produceRes);
   * ```
   */
  static from<T, E>(
    fn: () => Result<T, E> | PromiseLike<Result<T, E>>,
  ): Task<T, E> {
    const p = new Promise<Result<T, E>>((resolve) => resolve(fn()))
      .catch(asInfallible);

    return new Task<T, E>((resolve, reject) => p.then(resolve, reject));
  }

  /**
   * Use this to create a `Task<T, E>` from a `Promise<T>`.
   *
   * You have to provide an `errorMapFn` in case the promise rejects, so that
   * the type can be inferred.
   *
   * If you are certain(!) that the provided promise will never reject, you can
   * provide the {@linkcode asInfallible} helper from the core module.
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { asInfallible, Task } from "../mod.ts";
   *
   * const willBeString = Promise.resolve("42");
   *
   * const task: Task<string, never> = Task.fromPromise(
   *   willBeString,
   *   asInfallible,
   * );
   *
   * await task;
   * ```
   */
  static fromPromise<T, E>(
    promise: Promise<T>,
    errorMapFn: (reason: unknown) => E,
  ): Task<T, E> {
    return Task.fromFallible(() => promise, errorMapFn);
  }

  /**
   * Use this to construct a `Task<T, E>` from the return value of a fallible
   * function.
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { Task } from "./task.ts";
   *
   * async function rand(): Promise<number> {
   *   throw new TypeError("Oops");
   * }
   *
   * function toTypeError(e: unknown): TypeError {
   *   if (e instanceof TypeError) return e;
   *   return TypeError("Unexpected error", { cause: e });
   * }
   *
   * const task: Task<number, TypeError> = Task.fromFallible(
   *   rand,
   *   toTypeError,
   * )
   * ```
   */
  static fromFallible<T, E>(
    fn: () => T | PromiseLike<T>,
    errorMapFn: (reason: unknown) => E,
  ): Task<T, E> {
    const p = new Promise<T>((resolve) => resolve(fn()))
      .then((v) => Ok(v), (e) => Err(errorMapFn(e)));

    return new Task<T, E>((resolve, reject) => p.then(resolve, reject));
  }

  /**
   * Use this lift a function into a `Task` context, by composing the wrapped
   * function with a `Result` constructor and an error mapping function.
   *
   * If no constructor is provided, `Ok` is used as a default.
   *
   * This higher order function is especially useful to intergrate 3rd party
   * code into your `Task` pipelines.
   *
   * @category Task#Advanced
   *
   * @example
   * ```
   * import { Err, Ok, Result, Task } from "../mod.ts";
   *
   * async function toSpecialString(s: string): Promise<string> {
   *   if (s.length % 3 === 0) return s;
   *   throw TypeError("Not confomrming to schema");
   * }
   *
   * function toTypeError(e: unknown): TypeError {
   *   if (e instanceof TypeError) return e;
   *   return TypeError("Unexpected error", { cause: e });
   * }
   *
   * const lifted = Task.liftFallible(toSpecialString, toTypeError);
   *
   * const task: Task<string, TypeError> = Task.succeed("abcd").andThen(lifted);
   * ```
   */
  static liftFallible<Args extends unknown[], R, E, T = R>(
    fn: (...args: Args) => R | PromiseLike<R>,
    errorMapFn: (reason: unknown) => E,
    ctor: (arg: R) => Result<T, E> | PromiseLike<Result<T, E>> = Ok as (
      arg: R,
    ) => Result<T, E>,
  ): (...args: Args) => Task<T, E> {
    return function (...args: Args) {
      const p = new Promise<R>((resolve) => resolve(fn(...args)))
        .then((v) => ctor(v), (e) => Err(errorMapFn(e)));

      return new Task<T, E>((resolve, reject) => p.then(resolve, reject));
    };
  }

  /**
   * ======================
   * TASK INSTANCE METHODS
   * ======================
   */

  /**
   * Use this to return the `Task` itself. Canonical identity function.
   *
   * Mostly useful for flattening or en lieu of a noop.
   *
   * This is mostly provided for compatibility with with `Result<T, E>`.
   *
   * @category Task#Basic
   */
  id(): Task<T, E> {
    return this;
  }

  clone(): Task<T, E> {
    return new Task<T, E>((resolve, reject) => {
      this.then((res) => resolve(res.clone()), reject);
    });
  }

  map<T2>(mapFn: (v: T) => T2 | PromiseLike<T2>): Task<T2, E> {
    return new Task<T2, E>((resolve, reject) => {
      this.then((res) => {
        if (res.isErr()) {
          resolve(res);
          return;
        }
        try {
          const mapped = mapFn(res.unwrap());
          if (_isThenable(mapped)) {
            mapped.then((v) => resolve(Ok(v)), reject);
          } else {
            resolve(Ok(mapped));
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  mapOr<T2>(
    mapFn: (v: T) => T2 | PromiseLike<T2>,
    orValue: T2 | PromiseLike<T2>,
  ): Task<T2, never> {
    return new Task<T2, never>((resolve, reject) => {
      this.then((res) => {
        try {
          const source = res.isErr() ? orValue : mapFn(res.unwrap());
          if (_isThenable(source)) {
            source.then((v) => resolve(Ok(v)), reject);
          } else {
            resolve(Ok(source));
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  mapOrElse<T2>(
    mapFn: (v: T) => T2 | PromiseLike<T2>,
    orFn: (e: E) => T2 | PromiseLike<T2>,
  ): Task<T2, never> {
    return new Task<T2, never>((resolve, reject) => {
      this.then((res) => {
        try {
          const source = res.isErr()
            ? orFn(res.unwrap())
            : mapFn(res.unwrap());
          if (_isThenable(source)) {
            source.then((v) => resolve(Ok(v)), reject);
          } else {
            resolve(Ok(source));
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  mapErr<E2>(mapFn: (v: E) => E2 | PromiseLike<E2>): Task<T, E2> {
    return new Task<T, E2>((resolve, reject) => {
      this.then((res) => {
        if (res.isOk()) {
          resolve(res);
          return;
        }
        try {
          const mapped = mapFn(res.unwrap());
          if (_isThenable(mapped)) {
            mapped.then((e) => resolve(Err(e)), reject);
          } else {
            resolve(Err(mapped));
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  andThen<T2, E2>(
    thenFn: (v: T) => Result<T2, E2> | PromiseLike<Result<T2, E2>>,
  ): Task<T2, E | E2> {
    return new Task<T2, E | E2>((resolve, reject) => {
      this.then((res) => {
        if (res.isErr()) {
          resolve(res);
          return;
        }
        try {
          const next = thenFn(res.unwrap());
          if (_isThenable(next)) {
            next.then(resolve, reject);
          } else {
            resolve(next);
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  orElse<T2, E2>(
    elseFn: (v: E) => Result<T2, E2> | PromiseLike<Result<T2, E2>>,
  ): Task<T | T2, E2> {
    return new Task<T | T2, E2>((resolve, reject) => {
      this.then((res) => {
        if (res.isOk()) {
          resolve(res);
          return;
        }
        try {
          const next = elseFn(res.unwrap());
          if (_isThenable(next)) {
            next.then(resolve, reject);
          } else {
            resolve(next);
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  /**
   * Use this to conditionally pass-through the encapsulated value `<T>`
   * based upon the outcome of the supplied `ensureFn`.
   *
   * In case of `Err<E>`, this method short-circuits.
   *
   * In case of `Ok<T>`, the supplied `ensureFn` is called with the encapsulated
   * value `<T>` and if the return value is:
   *  - `Ok<T2>`: it is discarded and the original `Ok<T>` is returned
   *  - `Err<E2>`: `Err<E2>` is returned
   *
   * See {@linkcode Task#orEnsure} for the opposite case.
   *
   * This is equivalent to chaining:
   * `original.andThen(ensureFn).and(original)`
   *
   * |**LHS andEnsure RHS**|**RHS: Ok<T2>**|**RHS: Err<E2>**|
   * |:-------------------:|:-------------:|:--------------:|
   * |  **LHS: Ok<T>**     |     Ok<T>     |     Err<E2>    |
   * |  **LHS: Err<E>**    |     Err<E>    |     Err<E>     |
   *
   * @category Task#Advanced
   *
   * @example
   * ```typescript
   * import { Task } from "./task.ts";
   *
   * function getPath(): Task<string, Error> { return Task.succeed("/home")};
   * function isReadableDir(path: string): Task<void, TypeError> { return Task.succeed(undefined) };
   * function getFileExtensions(path: string): Task<string[], Error> { return Task.succeed([".ts"])};
   *
   * getPath()
   *   .andEnsure(isReadableDir)
   *   .andThen(getFileExtensions)
   *   .inspect((exts: string[]) => console.log(exts))
   *   .inspectErr((err: Error | TypeError) => console.log(err))
   * ```
   */
  andEnsure<T2, E2>(
    ensureFn: (v: T) => Result<T2, E2> | PromiseLike<Result<T2, E2>>,
  ): Task<T, E | E2> {
    return new Task<T, E | E2>((resolve, reject) => {
      this.then((res) => {
        if (res.isErr()) {
          resolve(res);
          return;
        }
        try {
          const check = ensureFn(res.unwrap());
          if (_isThenable(check)) {
            check.then((checkRes) => resolve(checkRes.and(res)), reject);
          } else {
            resolve(check.and(res));
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  /**
   * Use this to conditionally pass-through the encapsulated value `<E>`
   * based upon the outcome of the supplied `ensureFn`.
   *
   * In case of `Ok<T>`, this method short-circuits.
   *
   * In case of `Err<E>`, the supplied `ensureFn` is called with the encapsulated
   * value `<E>` and if the return value is:
   *  - `Ok<T2>`: it is returned
   *  - `Err<T2>`: it is discarded and the original `Err<E>` is returned
   *
   * See {@linkcode Task#andEnsure} for the opposite case.
   *
   * This is equivalent to chaining:
   * `original.orElse(ensureFn).or(original)`
   *
   * |**LHS orEnsure RHS**|**RHS: Ok<T2>**|**RHS: Err<E2>**|
   * |:------------------:|:-------------:|:--------------:|
   * |  **LHS: Ok<T>**    |     Ok<T>     |     Ok<T>      |
   * |  **LHS: Err<E>**   |     Ok<T2>    |     Err<E>     |
   *
   * @category Task#Advanced
   *
   * @example
   * ```typescript
   * import { Task } from "./task.ts";
   *
   * function getConfig(): Task<string, RangeError> { return Task.succeed("secret")};
   * function getFallback(err: RangeError): Task<string, Error> { return Task.succeed("default")};
   * function configureService(path: string): Task<void, TypeError> {return Task.succeed(undefined)};
   *
   * getConfig()
   *   .orEnsure(getFallback)
   *   .andThen(configureService)
   *   .inspect((_: void) => console.log("Done!"))
   *   .inspectErr((err: RangeError | TypeError) => console.log(err))
   * ```
   */
  orEnsure<T2, E2>(
    ensureFn: (v: E) => Result<T2, E2> | PromiseLike<Result<T2, E2>>,
  ): Task<T | T2, E> {
    return new Task<T | T2, E>((resolve, reject) => {
      this.then((res) => {
        if (res.isOk()) {
          resolve(res);
          return;
        }
        try {
          const check = ensureFn(res.unwrap());
          if (_isThenable(check)) {
            check.then((checkRes) => resolve(checkRes.or(res)), reject);
          } else {
            resolve(check.or(res));
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  zip<T2, E2>(
    rhs: Result<T2, E2> | PromiseLike<Result<T2, E2>>,
  ): Task<[T, T2], E | E2> {
    return new Task<[T, T2], E | E2>((resolve, reject) => {
      this.then((res) => {
        if (res.isErr()) {
          resolve(res);
          return;
        }
        if (_isThenable(rhs)) {
          rhs.then((rhsRes) => resolve(res.zip(rhsRes)), reject);
        } else {
          resolve(res.zip(rhs));
        }
      }, reject);
    });
  }

  tap(tapFn: (v: Result<T, E>) => void | PromiseLike<void>): Task<T, E> {
    return new Task<T, E>((resolve, reject) => {
      this.then((res) => {
        try {
          const cloned = res.clone();
          const voidResult = tapFn(cloned);
          if (_isThenable(voidResult)) {
            voidResult.then(() => resolve(res), reject);
          } else {
            resolve(res);
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  inspect(inspectFn: (v: T) => void | PromiseLike<void>): Task<T, E> {
    return new Task<T, E>((resolve, reject) => {
      this.then((res) => {
        if (res.isErr()) {
          resolve(res);
          return;
        }
        try {
          const voidResult = inspectFn(res.unwrap());
          if (_isThenable(voidResult)) {
            voidResult.then(() => resolve(res), reject);
          } else {
            resolve(res);
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  inspectErr(inspectFn: (v: E) => void | PromiseLike<void>): Task<T, E> {
    return new Task<T, E>((resolve, reject) => {
      this.then((res) => {
        if (res.isOk()) {
          resolve(res);
          return;
        }
        try {
          const voidResult = inspectFn(res.unwrap());
          if (_isThenable(voidResult)) {
            voidResult.then(() => resolve(res), reject);
          } else {
            resolve(res);
          }
        } catch (e) {
          reject(e);
        }
      }, reject);
    });
  }

  /**
   * @deprecated (will be removed in 1.0.0) use {@linkcode Task#andEnsure} instead
   */
  trip<T2, E2>(
    tripFn: (v: T) => Result<T2, E2> | PromiseLike<Result<T2, E2>>,
  ): Task<T, E | E2> {
    return this.andEnsure(tripFn);
  }

  /**
   * @deprecated (will be removed in 1.0.0) use {@linkcode Task#orEnsure} instead
   */
  rise<T2, E2>(
    riseFn: (v: E) => Result<T2, E2> | PromiseLike<Result<T2, E2>>,
  ): Task<T | T2, E> {
    return this.orEnsure(riseFn);
  }

  /**
   * Use this to get the wrapped value out of an `Task<T, E>` instance
   *
   * Returns the wrapped value of type `<T>` in case of `Ok<T>` OR
   * `<E>` in case of `Err<E>`.
   *
   * In contrast to other implementations, this method NEVER throws an
   * exception
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { assert } from "@std/assert";
   * import { Result } from "../core/result.ts";
   * import { Task } from "./task.ts";
   *
   * const ok = Result(42) as Result<number, string>;
   * const task = Task.of(ok);
   *
   * const union: number | string = await task.unwrap();
   *
   * assert(union === 42);
   * ```
   */
  unwrap(): Promise<T | E> {
    return this.then((res) => res.unwrap());
  }

  /**
   * Same as {@linkcode Task#unwrap} but returns a default value in case the
   * underlying `Result<T, E>` is an `Err<E>`
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { assert } from "@std/assert";
   * import { Result } from "../core/result.ts";
   * import { Task } from "./task.ts";
   *
   * const err = Result(Error()) as Result<number, Error>;
   * const task = Task.of(err);
   *
   * const union: number | string = await task.unwrapOr(Promise.resolve("foo"));
   *
   * assert(union === "foo");
   * ```
   */
  unwrapOr<T2>(orValue: T2 | PromiseLike<T2>): Promise<T | T2> {
    return this.then((res) => {
      if (res.isOk()) return res.unwrap();
      return orValue;
    });
  }

  /**
   * Same as {@linkcode Task#unwrap} but returns a fallback value, which can based
   * constructed from the underlying value of type `<E>` in case of `Err<E>`
   *
   * @category Task#Basic
   *
   * @example
   * ```typescript
   * import { assert } from "@std/assert";
   * import { Result } from "../core/result.ts";
   * import { Task } from "./task.ts";
   *
   * const err = Result(Error("foo")) as Result<number, Error>;
   * const task = Task.of(err);
   *
   * const union: number | string = await task.unwrapOrElse(
   *   async (err) => err.message
   * );
   *
   * assert(union === "foo");
   * ```
   */
  unwrapOrElse<T2>(orFn: (e: E) => T2 | PromiseLike<T2>): Promise<T | T2> {
    return this.then((res) => {
      if (res.isOk()) return res.unwrap();
      return orFn(res.unwrap());
    });
  }

  /**
   * Use this to obtain an async iterator of the encapsulated value `<T>`
   *
   * In case of failure, this method returns the empty `AsyncIteratorResult`
   *
   * @category Task#Advanced
   *
   * @example
   * ```typescript
   * import { assert } from "@std/assert"
   * import { Err, Ok, Result, Task } from "../mod.ts";
   *
   * const success = Task.succeed(42);
   * const failure = Task.fail(Error());
   *
   * async function main() {
   *   const okIter = success.iter();
   *   const errIter = failure.iter();
   *
   *   let okCount = 0;
   *   let okYieldedValue = undefined;
   *
   *   for await (const v of okIter) {
   *     okCount += 1;
   *     okYieldedValue = v;
   *   }
   *
   *   let errCount = 0;
   *   let errYieldedValue = undefined;
   *
   *   for await (const v of errIter) {
   *     errCount += 1;
   *     errYieldedValue = v;
   *   }
   *
   *   assert(okCount === 1);
   *   assert(okYieldedValue === 42);
   *   assert(errCount === 0)
   *   assert(errYieldedValue === undefined);
   * }
   *
   * main().then(() => console.log("Done"));
   * ```
   */
  async *iter(): AsyncIterableIterator<T> {
    const res = await this;

    if (res.isErr()) return;

    yield res.unwrap();
  }

  /**
   * ============================
   * WELL-KNOWN SYMBOLS & METHODS
   * ============================
   */

  /**
   * Use this to get the full string tag
   * Short-hand for `Object.prototype.toString.call(task)`
   *
   * See the [reference](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/toString)
   *
   * @category Task#Advanced
   *
   * @example
   * ```typescript
   * import { assert } from "@std/assert";
   * import { Task } from "./task.ts"
   *
   * const tag = Task.succeed(42).toString();
   *
   * assert(tag === "[object grugway.Task]");
   * ```
   */
  override toString(): string {
    return Object.prototype.toString.call(this);
  }

  /**
   * This well-known symbol is called by `Object.prototype.toString` to
   * obtain a string representation of a value's type
   *
   * This maybe useful for debugging or certain logs
   *
   * The [`.toString()`]{@link this#toString} method is a useful short-hand in these scenarios
   *
   * See the [reference](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/toStringTag)
   *
   * @category Task#Advanced
   *
   * @example
   * ```typescript
   * import { assert } from "@std/assert";
   * import { Task } from "./task.ts"
   *
   * const task = Task.succeed({ a: 1, b: 2 });
   *
   * const toString = Object.prototype.toString;
   *
   * assert(toString.call(task) === "[object grugway.Task]");
   * assert(toString.call(Task) === "[object grugway.Task]");
   * ```
   */
  override get [Symbol.toStringTag](): string {
    return "grugway.Task";
  }

  /**
   * In case of success AND that the encapsulated value `<T>` implements the
   * async iterator protocol, this delegates to the underlying implementation
   *
   * In all other cases, it yields the empty `AsyncIteratorResult`
   *
   * @category Task#Advanced
   */
  async *[Symbol.asyncIterator](): AsyncIterableIterator<
    T extends AsyncIterable<infer U> ? U : never
  > {
    const res = await this;

    if (res.isErr()) return;

    const target = Object(res.unwrap());

    if (!target[Symbol.asyncIterator]) return;

    yield* target;
  }
}
