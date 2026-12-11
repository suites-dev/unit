import type { Type } from '@suites/types.common';
import type { StubbedInstance } from '@suites/types.doubles';
import type {
  TestBedBuilder as TestBedBuilderCore,
  SociableTestBedBuilderState,
  UnitReference as UnitReferenceCore,
} from '@suites/core.unit';

/**
 * Represents a test double instance where all methods and properties are stubbed.
 *
 * This abstract type provides the foundation for creating test doubles in unit tests.
 * When the testing adapter's `/metadata` declaration is referenced, this type gains
 * framework-specific capabilities through TypeScript module augmentation.
 *
 * @template T The type of the object being transformed into a test double
 *
 * @remarks
 * This is a base abstraction that adapters enhance with concrete implementations.
 * The actual runtime behavior depends on which testing adapter is installed.
 *
 * @since 3.0.0
 * @see {@link https://suites.dev/docs/api-reference/types | Type Reference}
 */
export type Mocked<T> = StubbedInstance<T>;

type SociableTestBedBuilderMode = 'initial' | 'selective' | 'composed';

export type SociableTestBedBuilder<
  TClass,
  TMode extends SociableTestBedBuilderMode = 'initial',
> = SociableTestBedBuilderState<TClass, TMode>;

export interface SolitaryTestBedBuilder<TClass> extends TestBedBuilder<TClass> {}

/**
 * Provides access to mocked dependencies in the test environment.
 *
 * The `unitRef` allows you to retrieve mocked instances of dependencies
 * to configure their behavior or verify interactions. This is essential for
 * controlling how mocked dependencies respond during tests.
 *
 * The return type of `.get()` is augmented by adapter packages to provide
 * framework-specific mock types. Configure augmentation by referencing the
 * adapter's `/metadata` declarations in your suites.d.ts.
 *
 * @since 3.0.0
 * @see {@link https://suites.dev/docs/api-reference/unit-reference | UnitReference API Reference}
 *
 * @example
 * ```ts
 * import { TestBed } from '@suites/unit';
 *
 * const { unit, unitRef } = await TestBed.solitary(MyService).compile();
 *
 * // Get a mocked dependency
 * const mockLogger = unitRef.get(Logger);
 * mockLogger.log.mockReturnValue('test');
 *
 * // Verify interactions
 * unit.doSomething();
 * expect(mockLogger.log).toHaveBeenCalled();
 * ```
 */
export interface UnitReference extends UnitReferenceCore {}

/**
 * A factory interface for creating UnitTestBed instances for testing classes.
 *
 * @see {@link https://suites.dev/docs/api-reference/testbed-solitary | TestBed Solitary}
 * @see {@link https://suites.dev/docs/api-reference/testbed-sociable | TestBed Sociable}
 * @since 3.0.0
 * @example
 * ```ts
 * import { TestBed } from '@suites/unit';
 * import { MyService } from './my-service.js';
 *
 * const { unit, unitRef } = await TestBed.solitary(MyService).compile();
 * ```
 */
export interface TestBed {
  /**
   * Creates a new TestBedBuilder instance for the given target class. This builder helps in configuring
   * and compiling the test environment for a class that should be tested in isolation (solitary).
   * It sets up the necessary dependencies and mocks, ensuring that the class under test is the primary
   * focus without interference from other components.
   *
   * @see {@link https://suites.dev/docs/api-reference/testbed-solitary | TestBed.solitary() API Reference}
   * @since 3.0.0
   * @template TClass - The class to be tested.
   * @param targetClass - The class to be tested.
   * @returns The TestBedBuilder instance configured for solitary testing.
   * @example
   * ```ts
   * import { TestBed } from '@suites/unit';
   * import { MyService } from './my-service.js';
   *
   * // MyService is now tested in isolation with all its dependencies mocked.
   * const { unit, unitRef } = await TestBed.solitary(MyService).compile();
   * ```
   */
  solitary<TClass>(targetClass: Type<TClass>): SolitaryTestBedBuilder<TClass>;

  /**
   * Constructs adapter-recognized collaborators recursively. Call expose(First, ...rest)
   * before configuring dependencies to limit construction to selected classes.
   * Both modes accept bind(token, Implementation) to construct an implementation
   * when a dependency requests the token.
   *
   * @see {@link https://suites.dev/docs/api-reference/testbed-sociable | TestBed.sociable() API Reference}
   * @template TClass - The type of the target class.
   * @param targetClass - The target class to be tested.
   * @returns A builder for recursive composition or one variadic selective exposure.
   * @since 3.0.0
   * @example
   * ```ts
   * import { TestBed } from '@suites/unit';
   * import { MyService } from './my-service.js';
   * import { AnotherService } from './another-service.js';
   *
   * const { unit, unitRef } = await TestBed.sociable(MyService).expose(AnotherService).compile();
   * // MyService is now tested with AnotherService exposed and not fully mocked.
   * ```
   */
  sociable<TClass>(targetClass: Type<TClass>): SociableTestBedBuilder<TClass>;
}

/**
 * Represents the outcome when a `TestBedBuilder` is compiled.
 *
 * @template TClass The class type being tested.
 * @since 3.0.0
 * @see {@link https://suites.dev/docs/api-reference | API Reference}
 */
export interface UnitTestBed<TClass> {
  /**
   * The instance of the class under test.
   *
   * @template TClass The class being tested.
   * @property TClass unit
   */
  unit: TClass;

  /**
   * A reference to the dependencies associated with the class under test.
   *
   * @property unitRef - A reference to the mocked dependencies of the class
   */
  unitRef: UnitReference;
}

/** Configures dependency replacements before compiling a unit. */
export interface TestBedBuilder<TClass> extends TestBedBuilderCore<TClass> {}
