import type { AbstractType, FinalValue } from '@suites/types.common';
import { UnitErrorCode } from '@suites/types.common';
import type { IdentifierMetadata, InjectableIdentifier } from '@suites/types.di';
import type { UnitTestBed } from '../../types.js';

export type DependencyOf<TIdentifier> =
  TIdentifier extends AbstractType<infer TDependency>
    ? TDependency
    : TIdentifier extends InjectableIdentifier<infer TDependency>
      ? TDependency
      : never;

// Constructors can also satisfy an adapter's structurally registered token type.
export type NonClassIdentifier<T> = Exclude<InjectableIdentifier<T>, AbstractType> &
  Partial<Record<typeof Symbol.hasInstance, never>>;

type ReadyValue<T> = unknown extends T
  ? unknown
  : T extends (...args: never[]) => unknown
    ? T
    : { [Key in keyof T]: T[Key] };

type Qualifier = [] | [metadata: IdentifierMetadata | undefined];

export interface OverrideMethods<TBuilder> {
  /** Inject a generated mock and retrieve it with unitRef.get() after compilation. */
  mock<TDependency>(
    identifier: InjectableIdentifier<TDependency>,
    ...qualifier: Qualifier
  ): TBuilder;
  /** Inject the supplied value by identity, including during construction. */
  final<TDependency>(
    identifier: AbstractType<TDependency> | NonClassIdentifier<TDependency>,
    value: ReadyValue<TDependency>,
    ...qualifier: Qualifier
  ): TBuilder;
}

export interface TestBedBuilder<TClass> extends OverrideMethods<TestBedBuilder<TClass>> {
  compile(): Promise<UnitTestBed<TClass>>;
}

export type Override = {
  readonly identifier: InjectableIdentifier;
  readonly metadata: IdentifierMetadata | undefined;
} & ({ readonly kind: 'mock' } | { readonly kind: 'final'; readonly value: FinalValue });

export class InvalidBuilderArgument extends TypeError {
  public readonly code = UnitErrorCode.INVALID_BUILDER_ARGUMENT;
  public readonly severity = 'error';

  public constructor(message: string) {
    super(`Invalid builder argument (code ${UnitErrorCode.INVALID_BUILDER_ARGUMENT})\n${message}`);
  }
}

export function requireIdentifier(identifier: InjectableIdentifier, method: string): void {
  if (identifier === null || identifier === undefined) {
    throw new InvalidBuilderArgument(`.${method}() requires a dependency identifier.`);
  }
}

export function overrideMethods<TBuilder>(
  next: (entry: Override) => TBuilder
): OverrideMethods<TBuilder> {
  return {
    mock(identifier, ...[metadata]) {
      requireIdentifier(identifier, 'mock');
      return next({ kind: 'mock', identifier, metadata });
    },
    final(identifier: InjectableIdentifier, value: FinalValue, ...[metadata]: Qualifier) {
      requireIdentifier(identifier, 'final');
      if (arguments.length < 2) {
        throw new InvalidBuilderArgument('.final() requires an identifier and a value.');
      }
      return next({ kind: 'final', identifier, metadata, value });
    },
  };
}
