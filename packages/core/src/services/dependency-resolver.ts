import { isDeepStrictEqual } from 'node:util';
import { DependencyResolutionError } from '@suites/types.common';
import type { AbstractType, FinalValue, Type } from '@suites/types.common';
import type { MockFunction, StubbedInstance } from '@suites/types.doubles';
import type {
  ClassInjectable,
  DependencyInjectionAdapter,
  IdentifierMetadata,
  InjectableIdentifier,
} from '@suites/types.di';
import type { CompositionBoundaryLookup, DependencyPathEntry } from './composition-boundary.js';
import type {
  DependencyContainer,
  IdentifierToFinal,
  IdentifierToMockOrFinal,
} from './dependency-container.js';
import { DependencyMap } from './dependency-map.js';

export type ResolverOptions =
  | { readonly mode: 'solitary' }
  | { readonly mode: 'selective' }
  | { readonly mode: 'composed'; readonly boundaries: CompositionBoundaryLookup };

type ResolvedDependency = Type | FinalValue | StubbedInstance<unknown>;
type ResolvedBoundary = { value: ResolvedDependency };

class ConstructorCycle extends DependencyResolutionError {
  constructor(
    readonly blocked: DependencyPathEntry,
    path: string
  ) {
    super(
      `Cannot compose circular constructor dependencies: ${path}. Declare an explicit dependency boundary to stop traversal.`
    );
  }
}

export class DependencyResolver {
  private readonly constructedInstances = new DependencyMap();
  private readonly dependencyMap = new DependencyMap();
  private readonly usedMockEntries = new Set<IdentifierToMockOrFinal>();
  private readonly availableClassesToExpose = new Set<InjectableIdentifier>();
  private readonly composedFinals: IdentifierToFinal[] = [];
  private readonly constructionPath: DependencyPathEntry[] = [];
  private readonly pendingProperties = new Map<() => void, DependencyPathEntry>();
  private readonly composedDependencies: IdentifierToMockOrFinal[0][] = [];

  constructor(
    private readonly classesToExpose: readonly Type[],
    private readonly mockedFromBeforeContainer: DependencyContainer,
    private readonly adapter: DependencyInjectionAdapter,
    private readonly mockFunction: MockFunction,
    private readonly options: ResolverOptions = { mode: 'solitary' }
  ) {}

  private shouldConstruct(identifier: InjectableIdentifier): identifier is Type {
    if (typeof identifier !== 'function') {
      return false;
    }
    return this.options.mode === 'composed'
      ? this.adapter.canAutoConstruct?.(identifier as Type) === true
      : this.classesToExpose.some((type) => type === identifier);
  }

  private resolveBoundary(
    identifier: InjectableIdentifier,
    metadata?: IdentifierMetadata
  ): ResolvedBoundary | undefined {
    if (this.options.mode === 'composed') {
      const boundary = this.options.boundaries.resolve(identifier, metadata);
      if (boundary === undefined) {
        return undefined;
      }
      if (boundary.kind === 'final') {
        this.composedFinals.push([{ identifier, metadata }, boundary.value]);
      }
      if (boundary.kind === 'guard') {
        return {
          value: boundary.create([...this.constructionPath, { identifier, metadata }]),
        };
      }

      const selectedEntry = this.mockedFromBeforeContainer.resolveEntry(
        identifier,
        boundary.metadata
      );
      if (selectedEntry !== undefined) {
        this.usedMockEntries.add(selectedEntry);
      }
      return { value: boundary.value };
    }

    const existingEntry = this.mockedFromBeforeContainer.resolveEntry(identifier, metadata);
    if (existingEntry !== undefined) {
      this.usedMockEntries.add(existingEntry);
      return { value: existingEntry[1] };
    }

    return undefined;
  }

  public resolveOrMock(
    identifier: InjectableIdentifier,
    metadata?: IdentifierMetadata
  ): ResolvedDependency {
    if (this.dependencyMap.has(identifier, metadata)) {
      return this.dependencyMap.get(identifier, metadata) as ResolvedDependency;
    }

    const boundary = this.resolveBoundary(identifier, metadata);
    if (boundary !== undefined) {
      this.dependencyMap.set(identifier, boundary.value, metadata);
      return boundary.value;
    }

    if (this.shouldConstruct(identifier)) {
      const instance = this.instantiateClass(identifier, metadata);
      if (!this.dependencyMap.has(identifier, metadata)) {
        this.dependencyMap.set(identifier, instance, metadata);
        if (this.options.mode === 'composed') {
          this.composedDependencies.push({ identifier, metadata });
        }
      }
      return instance;
    }

    // During property injection the subject can already exist even when its
    // class is outside the selection or the adapter has no construction hook.
    const constructed = this.constructedInstances.get(identifier, metadata);
    if (constructed !== undefined) {
      return constructed;
    }

    const mock = this.mockFunction();
    this.dependencyMap.set(identifier, mock, metadata);
    return mock;
  }

  private injectProperty(assign: () => void): void {
    try {
      assign();
    } catch (error) {
      if (!(error instanceof ConstructorCycle) || !this.constructionPath.includes(error.blocked)) {
        throw error;
      }
      this.pendingProperties.set(assign, error.blocked);
    }
  }

  public instantiateClass(
    type: Type,
    metadata: IdentifierMetadata | undefined = undefined,
    identifier: InjectableIdentifier = type
  ): ResolvedDependency {
    if (this.constructedInstances.has(identifier, metadata)) {
      return this.constructedInstances.get(identifier, metadata) as ResolvedDependency;
    }

    const key = { identifier, metadata };
    const tracksCycles = this.options.mode === 'composed';
    if (tracksCycles) {
      const blocked = this.constructionPath.find(
        (entry) => entry.identifier === identifier && isDeepStrictEqual(entry.metadata, metadata)
      );
      if (blocked) {
        const path = [...this.constructionPath, key]
          .map(({ identifier }) =>
            typeof identifier === 'function' ? identifier.name : String(identifier)
          )
          .join(' -> ');
        throw new ConstructorCycle(blocked, path);
      }
      this.constructionPath.push(key);
    }

    try {
      const injectableRegistry = this.adapter.inspect(type);

      injectableRegistry.list().forEach((injectable: ClassInjectable) => {
        this.availableClassesToExpose.add(injectable.identifier);
      });

      const ctorInjectables = injectableRegistry.list().filter(({ type }) => type === 'PARAM');
      const ctorParams = ctorInjectables.map((injectable) =>
        this.resolveOrMock(
          injectable.identifier,
          'metadata' in injectable ? injectable.metadata : undefined
        )
      );

      const instance = new type(...ctorParams);
      this.constructedInstances.set(identifier, instance, metadata);

      const propsInjectables = injectableRegistry.list().filter(({ type }) => type === 'PROPERTY');
      propsInjectables.forEach((injectable) => {
        this.injectProperty(() => {
          instance[injectable.property!.key] = this.resolveOrMock(
            injectable.identifier,
            'metadata' in injectable ? injectable.metadata : undefined
          );
        });
      });

      // A branch can be retried after a property encounters an unfinished ancestor.
      // Match that ancestor by injection key across attempts.
      for (const [assign, blocked] of this.pendingProperties) {
        if (blocked.identifier === identifier && isDeepStrictEqual(blocked.metadata, metadata)) {
          this.pendingProperties.delete(assign);
          this.injectProperty(assign);
        }
      }

      return instance;
    } finally {
      if (tracksCycles) {
        this.constructionPath.pop();
        if (this.constructionPath.length === 0) {
          this.pendingProperties.clear();
        }
      }
    }
  }

  public getComposedDependencies(): IdentifierToMockOrFinal[0][] {
    return this.composedDependencies;
  }

  public getResolvedDependencies(): IdentifierToMockOrFinal[] {
    return this.dependencyMap.entries();
  }

  public getResolutionSummary(): {
    composedFinals: IdentifierToFinal[];
    mocks: { metadata?: unknown; identifier: AbstractType }[];
    exposes: Type[];
    notFound: IdentifierToMockOrFinal[];
  } {
    const exposes = this.classesToExpose.filter((cls) => !this.availableClassesToExpose.has(cls));
    const mocks = this.mockedFromBeforeContainer
      .list()
      .filter(([injectable]) => typeof injectable.identifier === 'function')
      .filter(
        ([injectable]) => !this.availableClassesToExpose.has(injectable.identifier as AbstractType)
      );
    const notFound = this.mockedFromBeforeContainer
      .list()
      .filter((entry) => !this.usedMockEntries.has(entry));

    return {
      composedFinals: this.composedFinals,
      notFound,
      mocks: mocks.map(([injectable]) => injectable) as {
        metadata?: unknown;
        identifier: AbstractType;
      }[],
      exposes,
    };
  }
}
