import { ok } from 'node:assert/strict';
import type { Type } from '@suites/types.common';
import type {
  ClassInjectable,
  DependencyInjectionAdapter,
  IdentifierMetadata,
  InjectableIdentifier,
} from '@suites/types.di';
import type { DependencyPathEntry } from './composition-boundary.js';
import { CompositionBoundaryContainer } from './composition-boundary.js';
import { DependencyContainer } from './dependency-container.js';
import { DependencyResolver, type ResolverOptions } from './dependency-resolver.js';
import { SociableTestBedBuilder } from './builders/sociable-unit-builder.js';
import { UnitMocker } from './unit-mocker.js';

function registry(entries: [Type, ClassInjectable[]][]): DependencyInjectionAdapter {
  return {
    canAutoConstruct: (type: Type) => entries.some(([target]) => type === target),
    inspect: (type: Type) => ({
      list: () => entries.find(([target]) => type === target)?.[1] ?? [],
      resolve: () => undefined,
    }),
  } as DependencyInjectionAdapter;
}

const parameter = (identifier: InjectableIdentifier, metadata?: unknown): ClassInjectable =>
  ({ identifier, metadata, type: 'PARAM' }) as ClassInjectable;
const primary = { named: 'primary' };
const secondary = { named: 'secondary' };

class Client {
  read(): string {
    return 'live';
  }
}

class Repository {
  constructor(readonly client: Client) {}
}

class Service {
  constructor(readonly repository: Repository) {}
}

const adapter = registry([
  [Service, [parameter(Repository)]],
  [Repository, [parameter(Client)]],
  [Client, []],
]);

const composed = {
  mode: 'composed',
  boundaries: new CompositionBoundaryContainer([]),
} satisfies ResolverOptions;

function resolver(options: ResolverOptions = { mode: 'solitary' }) {
  return new DependencyResolver(
    [],
    new DependencyContainer([]),
    adapter,
    jest.fn(() => ({})),
    options
  );
}

function builderArgs() {
  const doubles = Promise.resolve({
    mock: jest.fn((implementation: unknown) => implementation ?? {}),
    stub: jest.fn,
  });
  return [
    doubles,
    new UnitMocker(
      doubles.then((value) => value.mock),
      Promise.resolve(adapter)
    ),
    Service,
    console,
  ] as const;
}

function builder() {
  return new SociableTestBedBuilder(...builderArgs());
}

describe('opt-in composition', () => {
  it('preserves implicit mocking when composition is not selected', () => {
    const instance = resolver().instantiateClass(Service) as Service;
    expect(instance.repository).not.toBeInstanceOf(Repository);
  });

  it('constructs transitive and leaf classes when selected', () => {
    const instance = resolver(composed).instantiateClass(Service) as Service;
    expect(instance.repository).toBeInstanceOf(Repository);
    expect(instance.repository.client).toBeInstanceOf(Client);
    expect(instance.repository.client.read()).toBe('live');
  });

  it('leaves an unbound abstract-only function token unresolved', () => {
    abstract class Port {
      abstract read(): string;
    }
    class Root {
      constructor(readonly port: Port) {}
    }
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([[Root, [parameter(Port)]]]),
      jest.fn(() => ({})),
      composed
    );

    const instance = current.instantiateClass(Root) as Root;
    expect(instance.port).not.toBeInstanceOf(Port);
  });

  it('does not compose an unbound abstract token with concrete members', () => {
    abstract class PartiallyImplementedPort {
      label(): string {
        return 'base';
      }

      abstract read(): string;
    }
    class Root {
      constructor(readonly port: PartiallyImplementedPort) {}
    }
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([[Root, [parameter(PartiallyImplementedPort)]]]),
      jest.fn(() => ({})),
      composed
    );

    const instance = current.instantiateClass(Root) as Root;
    expect(instance.port).not.toBeInstanceOf(PartiallyImplementedPort);
  });

  it('never treats a native constructor as a composable collaborator', () => {
    class Root {
      constructor(readonly value: unknown) {}
    }
    const mock = { marker: 'mock' };
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([[Root, [parameter(Object)]]]),
      jest.fn(() => mock),
      composed
    );

    const instance = current.instantiateClass(Root) as Root;
    expect(instance.value).toBe(mock);
  });

  it('resolves boundaries before inspecting their implementation graph', () => {
    const supplied = { read: jest.fn(() => 'mock') };
    const createGuard = jest.fn((path: readonly DependencyPathEntry[]) => {
      expect(path.map(({ identifier }) => identifier)).toEqual([Service, Repository, Client]);
      return supplied;
    });
    const inspect = jest.fn((type: Type) => {
      if (type === Client) {
        throw new Error('must not inspect a composition boundary');
      }
      return adapter.inspect(type);
    });
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      { inspect, canAutoConstruct: adapter.canAutoConstruct },
      jest.fn(() => ({})),
      {
        mode: 'composed',
        boundaries: new CompositionBoundaryContainer([
          { kind: 'guard', identifier: Client, metadata: undefined, create: createGuard },
        ]),
      }
    );

    const instance = current.instantiateClass(Service) as Service;
    expect(instance.repository.client).toBe(supplied);
    expect(inspect).not.toHaveBeenCalledWith(Client);
    expect(createGuard).toHaveBeenCalledTimes(1);
  });

  it('retains a boundary that deliberately resolves to undefined', () => {
    const inspect = jest.fn((type: Type) => adapter.inspect(type));
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      { inspect, canAutoConstruct: adapter.canAutoConstruct },
      jest.fn(() => ({})),
      {
        mode: 'composed',
        boundaries: new CompositionBoundaryContainer([
          // @ts-expect-error JavaScript can supply a boundary that returns undefined.
          { kind: 'guard', identifier: Client, metadata: undefined, create: () => undefined },
        ]),
      }
    );

    const instance = current.instantiateClass(Service) as Service;
    expect(instance.repository.client).toBeUndefined();
    expect(inspect).not.toHaveBeenCalledWith(Client);
  });

  it('prefers qualified boundaries and lets an unqualified boundary cover variants', () => {
    class Root {
      constructor(
        readonly first: Client,
        readonly second: Client
      ) {}
    }
    const defaultBoundary = { read: () => 'default' };
    const qualifiedBoundary = { read: () => 'qualified' };
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([[Root, [parameter(Client, primary), parameter(Client, secondary)]]]),
      jest.fn(() => ({})),
      {
        mode: 'composed',
        boundaries: new CompositionBoundaryContainer([
          { kind: 'guard', identifier: Client, metadata: undefined, create: () => defaultBoundary },
          {
            kind: 'guard',
            identifier: Client,
            metadata: secondary,
            create: () => qualifiedBoundary,
          },
        ]),
      }
    );

    const instance = current.instantiateClass(Root) as Root;
    expect(instance.first).toBe(defaultBoundary);
    expect(instance.second).toBe(qualifiedBoundary);
  });

  it('preserves qualified instance identity without merging occurrences', () => {
    class Root {
      constructor(
        readonly first: Client,
        readonly second: Client,
        readonly repeated: Client
      ) {}
    }
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([
        [
          Root,
          [parameter(Client, primary), parameter(Client, secondary), parameter(Client, primary)],
        ],
      ]),
      jest.fn(() => ({})),
      composed
    );

    const instance = current.instantiateClass(Root) as Root;
    expect(instance.first).not.toBe(instance.second);
    expect(instance.first).toBe(instance.repeated);
  });

  it('composes property dependencies and shares their graph identity', () => {
    class Root {
      first!: Repository;
      second!: Repository;
    }
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([
        [
          Root,
          [
            {
              identifier: Repository,
              value: Repository,
              type: 'PROPERTY',
              property: { key: 'first' },
            },
            {
              identifier: Repository,
              value: Repository,
              type: 'PROPERTY',
              property: { key: 'second' },
            },
          ],
        ],
        [Repository, [parameter(Client)]],
        [Client, []],
      ]),
      jest.fn(() => ({})),
      composed
    );

    const instance = current.instantiateClass(Root) as Root;
    expect(instance.first).toBeInstanceOf(Repository);
    expect(instance.second).toBe(instance.first);
    expect(instance.first.client).toBeInstanceOf(Client);
  });

  it('resolves a property whose constructor needs an unfinished ancestor', () => {
    class Parent {
      constructor(readonly child: Child) {}
    }
    class Child {
      link!: Link;
    }
    class Link {
      constructor(readonly parent: Parent) {}
    }
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([
        [Parent, [parameter(Child)]],
        [Child, [{ identifier: Link, value: Link, type: 'PROPERTY', property: { key: 'link' } }]],
        [Link, [parameter(Parent)]],
      ]),
      jest.fn(),
      composed
    );

    const parent = current.instantiateClass(Parent);
    ok(parent instanceof Parent);
    expect(parent.child.link.parent).toBe(parent);
  });

  it('fills a back-reference before passing the completed dependency to its parent', () => {
    class Root {
      readonly ready: boolean;
      constructor(parent: Parent) {
        this.ready = parent.child.parent === parent;
      }
    }
    class Parent {
      constructor(readonly child: Child) {}
    }
    class Child {
      parent!: Parent;
    }
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([
        [Root, [parameter(Parent)]],
        [Parent, [parameter(Child)]],
        [
          Child,
          [{ identifier: Parent, value: Parent, type: 'PROPERTY', property: { key: 'parent' } }],
        ],
      ]),
      jest.fn(),
      composed
    );
    const root = current.instantiateClass(Root);
    ok(root instanceof Root);
    expect(root.ready).toBe(true);
  });

  it('retains deferred properties when an ancestor constructor is retried', () => {
    class Root {
      constructor(readonly a: A) {}
    }
    class A {
      b!: B;
    }
    class B {
      constructor(
        readonly c: C,
        readonly root: Root
      ) {}
    }
    class C {
      b!: B;
    }
    const property: ClassInjectable = {
      identifier: B,
      value: B,
      type: 'PROPERTY',
      property: { key: 'b' },
    };
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([
        [Root, [parameter(A)]],
        [A, [property]],
        [B, [parameter(C), parameter(Root)]],
        [C, [property]],
      ]),
      jest.fn(),
      composed
    );
    const root = current.instantiateClass(Root);
    ok(root instanceof Root);
    expect(root.a.b.root).toBe(root);
    expect(root.a.b.c.b).toBe(root.a.b);
  });

  it('rejects a true constructor cycle reached through a property', () => {
    class Root {}
    class A {}
    class B {}
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([
        [Root, [{ identifier: A, value: A, type: 'PROPERTY', property: { key: 'link' } }]],
        [A, [parameter(B)]],
        [B, [parameter(A)]],
      ]),
      jest.fn(),
      composed
    );

    expect(() => current.instantiateClass(Root)).toThrow('Root -> A -> B -> A');
  });

  it('reports constructor cycles with their dependency path', () => {
    class One {}
    class Two {}
    const current = new DependencyResolver(
      [],
      new DependencyContainer([]),
      registry([
        [One, [parameter(Two)]],
        [Two, [parameter(One)]],
      ]),
      jest.fn(() => ({})),
      composed
    );

    expect(() => current.instantiateClass(One)).toThrow('One -> Two -> One');
  });

  it('keeps independently configured branches of one composed builder isolated', async () => {
    const composed = builder();
    const one = composed.mock(Client).final({ read: () => 'one' });
    const two = composed.mock(Client).impl(() => ({ read: () => 'two' }));

    const [original, first, second] = await Promise.all([
      composed.compile(),
      one.compile(),
      two.compile(),
    ]);
    expect(original.unit.repository.client.read()).toBe('live');
    expect(first.unit.repository.client.read()).toBe('one');
    expect(second.unit.repository.client.read()).toBe('two');
  });

  it('dispatches configured branches through subclass overrides on the original receiver', async () => {
    class ValidatedBuilder extends SociableTestBedBuilder<Service> {
      readonly #calls: string[] = [];

      get calls() {
        return this.#calls;
      }

      override expose(first: Type, ...rest: Type[]) {
        this.#calls.push('expose');
        if (first === Service) throw new Error('cannot expose the subject');
        return super.expose(first, ...rest);
      }

      override mock<T>(identifier: InjectableIdentifier<T>, metadata?: IdentifierMetadata) {
        this.#calls.push('mock');
        if (identifier === Service) throw new Error('cannot mock the subject');
        return super.mock(identifier, metadata);
      }

      override async compile() {
        await Promise.resolve();
        this.#calls.push('compile');
        return super.compile();
      }
    }
    const initial = new ValidatedBuilder(...builderArgs());
    const selective = initial.expose(Repository);
    expect(() => selective.expose(Service)).toThrow('cannot expose the subject');
    expect(() => selective.mock(Service)).toThrow('cannot mock the subject');
    const all = selective.expose(Client);
    const configured = selective.mock(Client).impl(() => ({ read: () => 'configured' }));
    expect(() => configured.mock(Service)).toThrow('cannot mock the subject');

    const [first, second, third, original] = await Promise.all([
      selective.compile(),
      all.compile(),
      configured.compile(),
      initial.compile(),
    ]);
    expect(first.unit.repository.client).not.toBeInstanceOf(Client);
    expect(second.unit.repository.client.read()).toBe('live');
    expect(third.unit.repository.client.read()).toBe('configured');
    expect(original.unit.repository.client.read()).toBe('live');
    expect(initial.calls).toEqual([
      'expose',
      'expose',
      'mock',
      'expose',
      'mock',
      'mock',
      'compile',
      'compile',
      'compile',
      'compile',
    ]);
  });

  it('keeps a nested compilation on a different builder in its own mode', async () => {
    const other = builder();
    class NestedBuilder extends SociableTestBedBuilder<Service> {
      override async compile() {
        const nested = await other.compile();
        expect(nested.unit.repository.client).toBeInstanceOf(Client);
        return super.compile();
      }
    }

    const selective = new NestedBuilder(...builderArgs()).expose(Repository);
    const { unit } = await selective.compile();
    expect(unit.repository.client).not.toBeInstanceOf(Client);
  });

  it('resolves an implemented mock before a final for the same identifier in either mode', async () => {
    for (const selected of [builder().expose(Repository), builder()]) {
      const { unit, unitRef } = await selected
        .mock(Client)
        .final({ read: () => 'final' })
        .mock(Client)
        .impl(() => ({ read: () => 'implemented' }))
        .compile();

      expect(unit.repository.client.read()).toBe('implemented');
      expect(unitRef.get(Client)).toBe(unit.repository.client);
    }
  });

  it('retains composed mode through both override forms', async () => {
    const implemented = await builder()
      .mock(Client)
      .impl(() => ({ read: () => 'implemented' }))
      .compile();
    const finalized = await builder()
      .mock(Client)
      .final({ read: () => 'final' })
      .compile();

    expect(implemented.unit.repository).toBeInstanceOf(Repository);
    expect(implemented.unit.repository.client.read()).toBe('implemented');
    expect(finalized.unit.repository).toBeInstanceOf(Repository);
    expect(finalized.unit.repository.client.read()).toBe('final');
  });

  it('offers recursive construction and optional initial exposure', () => {
    const initial = builder();
    expect(typeof initial.compile).toBe('function');
    expect(typeof initial.mock).toBe('function');
    expect(typeof initial.expose).toBe('function');
    expect('compose' in initial).toBe(false);
  });

  it('keeps variadic selective exposure mutually exclusive with composition', async () => {
    class EmptyLeaf {}
    class AnotherEmptyLeaf {}
    class Root {
      constructor(
        readonly leaf: EmptyLeaf,
        readonly anotherLeaf: AnotherEmptyLeaf
      ) {}
    }
    const currentAdapter = registry([[Root, [parameter(EmptyLeaf), parameter(AnotherEmptyLeaf)]]]);
    const doubles = Promise.resolve({
      mock: jest.fn((implementation: unknown) => implementation ?? {}),
      stub: jest.fn,
    });
    const createBuilder = () =>
      new SociableTestBedBuilder(
        doubles,
        new UnitMocker(
          doubles.then((value) => value.mock),
          Promise.resolve(currentAdapter)
        ),
        Root,
        console
      );

    const selective = createBuilder().expose(EmptyLeaf, AnotherEmptyLeaf);
    const composed = createBuilder().mock(EmptyLeaf).final({});
    const exposed = await selective.compile();

    expect('compose' in selective).toBe(false);
    expect('expose' in composed).toBe(false);
    expect(exposed.unit.leaf).toBeInstanceOf(EmptyLeaf);
    expect(exposed.unit.anotherLeaf).toBeInstanceOf(AnotherEmptyLeaf);
  });

  it('keeps earlier exposure branches intact when extending a selection', async () => {
    const initial = builder();
    const repository = initial.expose(Repository);
    const withClient = repository.expose(Client);
    const overridden = repository.mock(Client).final({ read: () => 'configured' });

    const [first, second, third] = await Promise.all([
      repository.compile(),
      withClient.compile(),
      overridden.compile(),
    ]);
    expect(first.unit.repository).toBeInstanceOf(Repository);
    expect(first.unit.repository.client).not.toBeInstanceOf(Client);
    expect(second.unit.repository.client.read()).toBe('live');
    expect(third.unit.repository.client.read()).toBe('configured');
    expect('expose' in overridden).toBe(false);
  });

  it('requires selective mode to expose at least one dependency', () => {
    expect(() => {
      // @ts-expect-error Selective exposure cannot be selected without a dependency.
      builder().expose();
    }).toThrow('Selective exposure requires at least one dependency');
    expect(() => {
      // @ts-expect-error Chained exposure also requires at least one dependency.
      builder().expose(Repository).expose();
    }).toThrow('Selective exposure requires at least one dependency');
  });

  it('rejects retrieving recursively composed real dependencies', async () => {
    const { unitRef } = await builder().compile();
    expect(() => unitRef.get(Repository)).toThrow('exposed dependency');
    expect(() => unitRef.get(Client)).toThrow('exposed dependency');
  });
});
