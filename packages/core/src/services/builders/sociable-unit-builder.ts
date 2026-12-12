import { AsyncLocalStorage } from 'node:async_hooks';
import type { FinalValue, Type } from '@suites/types.common';
import type { DoublesAdapter, StubbedInstance } from '@suites/types.doubles';
import type { IdentifierMetadata, InjectableIdentifier } from '@suites/types.di';
import type { MockOverride, UnitTestBed } from '../../types.js';
import type { IdentifierToFinal, IdentifierToMockOrFinal } from '../dependency-container.js';
import { normalizeIdentifier } from '../../normalize-identifier.static.js';
import { DependencyContainer } from '../dependency-container.js';
import type { ResolverOptions } from '../dependency-resolver.js';
import { CompositionBoundaryContainer, type CompositionBoundary } from '../composition-boundary.js';
import { UnitReference } from '../unit-reference.js';
import type { UnitMocker } from '../unit-mocker.js';

interface ExposureMethods<TClass> {
  initial: {
    expose(first: Type, ...rest: Type[]): SociableTestBedBuilderState<TClass, 'exposing'>;
  };
  exposing: {
    /** @deprecated Pass all classes in one variadic `.expose(First, ...rest)` call. */
    expose(first: Type, ...rest: Type[]): SociableTestBedBuilderState<TClass, 'exposing'>;
  };
}

export type SociableTestBedBuilderState<
  TClass,
  TMode extends 'initial' | 'exposing' | 'selective' | 'composed',
> = {
  mock<TDependency>(
    identifier: InjectableIdentifier<TDependency>,
    metadata?: IdentifierMetadata
  ): MockOverride<
    TDependency,
    TClass,
    SociableTestBedBuilderState<
      TClass,
      TMode extends 'initial' | 'composed' ? 'composed' : 'selective'
    >
  >;
  compile(): Promise<UnitTestBed<TClass>>;
} & (TMode extends keyof ExposureMethods<TClass> ? ExposureMethods<TClass>[TMode] : unknown);

interface BuilderContext<TClass> {
  readonly doubles: Promise<DoublesAdapter>;
  readonly mocker: UnitMocker;
  readonly targetClass: Type<TClass>;
  readonly logger: Pick<Console, 'warn'>;
}

type ConstructionMode =
  { readonly kind: 'selective'; readonly classes: readonly Type[] } | { readonly kind: 'composed' };

type Override = (
  | {
      readonly kind: 'mock';
      readonly create: (doubles: DoublesAdapter) => StubbedInstance<unknown>;
    }
  | { readonly kind: 'final'; readonly value: FinalValue }
) & {
  readonly identifier: InjectableIdentifier;
  readonly metadata: IdentifierMetadata | undefined;
};

interface SociableConfiguration {
  readonly mode: ConstructionMode;
  readonly overrides: readonly Override[];
}

const initialConfiguration: SociableConfiguration = { mode: { kind: 'composed' }, overrides: [] };

// A subclass can await work before calling super.compile(). Scope its branch
// to that call while preserving the original receiver and its private fields.
const overrideScope = new AsyncLocalStorage<{
  readonly context: BuilderContext<unknown>;
  readonly configuration: SociableConfiguration;
}>();

export class SociableTestBedBuilder<TClass> {
  readonly #context: BuilderContext<TClass>;

  constructor(
    doubles: Promise<DoublesAdapter>,
    mocker: UnitMocker,
    targetClass: Type<TClass>,
    logger: Pick<Console, 'warn'>
  ) {
    this.#context = { doubles, mocker, targetClass, logger };
  }

  #configuration(): SociableConfiguration {
    const scope = overrideScope.getStore();
    return scope?.context === this.#context ? scope.configuration : initialConfiguration;
  }

  public expose(first: Type, ...rest: Type[]): SociableTestBedBuilderState<TClass, 'exposing'> {
    return this.#expose(this.#configuration(), first, rest);
  }

  public mock<TDependency>(
    identifier: InjectableIdentifier<TDependency>,
    metadata?: IdentifierMetadata
  ): MockOverride<TDependency, TClass, SociableTestBedBuilderState<TClass, 'composed'>> {
    return this.#mock(this.#configuration(), identifier, metadata);
  }

  public compile(): Promise<UnitTestBed<TClass>> {
    return compile(this.#context, this.#configuration());
  }

  #dispatch<TResult>(
    configuration: SociableConfiguration,
    method: 'mock' | 'expose' | 'compile',
    inherited: () => TResult,
    overridden: () => TResult
  ): TResult {
    if (this[method] === SociableTestBedBuilder.prototype[method]) {
      return inherited();
    }
    return overrideScope.run({ context: this.#context, configuration }, overridden);
  }

  #branch(configuration: SociableConfiguration): SociableTestBedBuilderState<TClass, 'composed'> {
    return {
      mock: (identifier, metadata) =>
        this.#dispatch(
          configuration,
          'mock',
          () => this.#mock(configuration, identifier, metadata),
          () => this.mock(identifier, metadata)
        ),
      compile: () =>
        this.#dispatch(
          configuration,
          'compile',
          () => compile(this.#context, configuration),
          () => this.compile()
        ),
    };
  }

  #expose(
    configuration: SociableConfiguration,
    first: Type,
    rest: readonly Type[]
  ): SociableTestBedBuilderState<TClass, 'exposing'> {
    if (!first) {
      throw new TypeError('Selective exposure requires at least one dependency');
    }
    const previous = configuration.mode.kind === 'selective' ? configuration.mode.classes : [];
    const selection: SociableConfiguration = {
      ...configuration,
      mode: { kind: 'selective', classes: [...previous, first, ...rest] },
    };
    return {
      ...this.#branch(selection),
      expose: (first, ...rest) =>
        this.#dispatch(
          selection,
          'expose',
          () => this.#expose(selection, first, rest),
          () => this.expose(first, ...rest)
        ),
    };
  }

  #mock<TDependency>(
    configuration: SociableConfiguration,
    identifier: InjectableIdentifier<TDependency>,
    metadata?: IdentifierMetadata
  ): MockOverride<TDependency, TClass, SociableTestBedBuilderState<TClass, 'composed'>> {
    const withOverride = (override: Override) =>
      this.#branch({ ...configuration, overrides: [...configuration.overrides, override] });

    return {
      impl: (implementation) =>
        withOverride({
          kind: 'mock',
          identifier,
          metadata,
          create: (doubles) => doubles.mock(implementation(doubles.stub)),
        }),
      final: (value) => withOverride({ kind: 'final', identifier, metadata, value }),
    };
  }
}

async function compile<TClass>(
  context: BuilderContext<TClass>,
  configuration: SociableConfiguration
): Promise<UnitTestBed<TClass>> {
  const doubles = await context.doubles;
  const entries: IdentifierToMockOrFinal[] = [];
  const finalized: IdentifierToFinal[] = [];
  const boundaries: CompositionBoundary[] = [];

  const mocks = configuration.overrides.filter(({ kind }) => kind === 'mock');
  const finals = configuration.overrides.filter(({ kind }) => kind === 'final');
  for (const override of [...mocks, ...finals]) {
    const { identifier, metadata } = override;
    const key = normalizeIdentifier(identifier, metadata);
    if (override.kind === 'mock') {
      const value = override.create(doubles);
      entries.push([key, value]);
      boundaries.push({ kind: 'mock', identifier, metadata, value });
    } else {
      const entry: IdentifierToFinal = [key, override.value];
      entries.push(entry);
      finalized.push(entry);
      boundaries.push({ kind: 'final', identifier, metadata, value: override.value });
    }
  }

  const overrides = new DependencyContainer(entries);
  const { mode } = configuration;
  const classes = mode.kind === 'selective' ? mode.classes : [];
  const options = (
    mode.kind === 'selective'
      ? { mode: 'selective' }
      : { mode: 'composed', boundaries: new CompositionBoundaryContainer(boundaries) }
  ) satisfies ResolverOptions;
  const { container, instance, resolution, composedDependencies } =
    await context.mocker.constructUnit(context.targetClass, classes, overrides, options);

  resolution.mocks.forEach((identifier) => {
    context.logger.warn(`Suites Warning: Unreachable Mock Configuration Detected.
You attempted to mock '${identifier.identifier.name}', which is not directly involved in the current testing context of '${context.targetClass.name}'.
This mock will not affect the outcome of your tests because '${identifier.identifier.name}' is neither a direct dependency of the tested unit nor is it
among the dependencies explicitly exposed. If '${identifier.identifier.name}' does not influence the unit under test, consider removing this mock from your
setup to streamline your test configuration. However, if this mock is crucial, verify that all required dependencies are correctly exposed.
For detailed guidance on configuring sociable tests, please consult: https://suites.dev/docs.`);
  });

  resolution.exposes.forEach((identifier) => {
    context.logger.warn(`Suites Warning: Unreachable Exposed Dependency Detected.
The dependency '${identifier.name}' has been exposed but cannot be reached within the current testing context.
This typically occurs because '${identifier.name}' is not a direct dependency of the unit under test (${context.targetClass.name}) nor any
of its other exposed dependencies. Exposing '${identifier.name}' without it being accessible from the unit under test or
its dependencies may lead to incorrect test configurations. To resolve this, please review and adjust your testing
setup to ensure all necessary dependencies are interconnected. Alternatively, if '${identifier.name}' does not influence
the unit under test, consider removing its exposure from your test setup.
For detailed instructions and best practices, refer to our documentation: https://suites.dev/docs.`);
  });

  return {
    unit: instance,
    unitRef: new UnitReference(
      container,
      classes,
      mode.kind === 'composed'
        ? (resolution.composedFinals ?? finalized)
        : finalized.filter(
            (entry) => overrides.resolveEntry(entry[0].identifier, entry[0].metadata) === entry
          ),
      composedDependencies
    ),
  };
}
