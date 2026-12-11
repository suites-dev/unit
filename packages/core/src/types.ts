import type { UnitReference } from './services/unit-reference.js';

/**
 * Represents the testing environment for a specific class, encapsulating both the instance
 * of the class under test and references to its dependencies. This setup is crucial for
 * conducting isolated and controlled unit tests.
 *
 * @template TClass The type of the class being tested. This generic parameter ensures type safety
 * and consistency across the testing code.
 * @since 3.0.0
 * @see {@link https://suites.dev/docs/api-reference/testbed-solitary | TestBed.solitary() API Reference}
 * @see {@link https://suites.dev/docs/api-reference/testbed-sociable | TestBed.sociable() API Reference}
 *
 * @example
 * ```ts
 * const { unit, unitRef } = await TestBed.solitary(UserService).compile();
 *
 * // Access the class under test
 * const result = await unit.createUser({ name: 'John' });
 *
 * // Configure mock behavior
 * const database = unitRef.get(Database);
 * database.save.mockResolvedValue({ id: 1 });
 * ```
 */
export interface UnitTestBed<TClass> {
  /**
   * The instance of the class being tested. This property provides direct access to the class,
   * allowing tests to interact with it as needed.
   *
   * @since 3.0.0
   * @see {@link https://suites.dev/docs/api-reference/testbed-solitary | TestBed.solitary() API Reference}
   */
  unit: TClass;

  /**
   * A reference to the mocked dependencies of the class. This object allows tests to manipulate,
   * access, and verify the interactions with the class's dependencies, crucial for thorough testing.
   *
   * @since 3.0.0
   * @see {@link https://suites.dev/docs/api-reference/unit-reference | UnitReference API Reference}
   */
  unitRef: UnitReference;
}
