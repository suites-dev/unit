import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { TestBed } from '@suites/unit';

@Injectable()
class Leaf {
  prefix(): string {
    return 'live:';
  }
}

@Injectable()
class Repository {
  constructor(readonly leaf: Leaf) {}
  read(): string {
    return this.leaf.prefix() + 'value';
  }
}

@Injectable()
class Service {
  constructor(readonly repository: Repository) {}
  read(): string {
    return this.repository.read();
  }
}

class EmptyLeaf {}

class AnotherEmptyLeaf {}

@Injectable()
class EmptyLeafRoot {
  constructor(
    readonly leaf: EmptyLeaf,
    readonly anotherLeaf: AnotherEmptyLeaf
  ) {}
}

describe('default sociable composition', () => {
  it('assigns a property back-reference after the subject is constructed', async () => {
    @Injectable()
    class Child {
      @Inject(forwardRef(() => Root))
      root!: Pick<Root, 'child'>;
    }
    @Injectable()
    class Root {
      constructor(readonly child: Child) {}
    }
    const { unit } = await TestBed.sociable(Root).compile();
    expect(unit.child.root).toBe(unit);
  });

  it('injects the constructed subject into an explicitly exposed child', async () => {
    @Injectable()
    class Root {
      @Inject(forwardRef(() => Child))
      child!: Pick<Child, 'parent'>;
    }
    @Injectable()
    class Child {
      constructor(readonly parent: Root) {}
    }

    const selected = TestBed.sociable(Root).expose(Child);
    const { unit } = await selected.compile();
    expect(unit.child).toBeInstanceOf(Child);
    expect(unit.child.parent).toBe(unit);

    const overridden = await selected
      .mock(Root)
      .impl(() => ({}))
      .compile();
    expect(overridden.unit.child.parent).toBe(overridden.unitRef.get(Root));
    expect(overridden.unit.child.parent).not.toBe(overridden.unit);
  });

  it('injects a solitary subject into its own property', async () => {
    @Injectable()
    class Root {
      @Inject(forwardRef(() => Root))
      self!: Root;
    }

    const { unit } = await TestBed.solitary(Root).compile();
    expect(unit.self).toBe(unit);
  });

  it('retrieves the mock that breaks a constructor cycle at the subject', async () => {
    @Injectable()
    class Child {
      constructor(@Inject(forwardRef(() => Root)) readonly parent: Pick<Root, 'read'>) {}
    }
    @Injectable()
    class Root {
      constructor(readonly child: Child) {}
      read(): string {
        return 'real';
      }
    }
    const { unit, unitRef } = await TestBed.sociable(Root)
      .mock(Root)
      .impl((stub) => ({ read: stub().mockReturnValue('mock') }))
      .compile();
    expect(unit.child.parent).toBe(unitRef.get(Root));
    expect(unit.child.parent.read()).toBe('mock');
    expect(unit.read()).toBe('real');
  });

  it('constructs the discovered class graph recursively', async () => {
    const { unit, unitRef } = await TestBed.sociable(Service).compile();
    expect(unit.repository).toBeInstanceOf(Repository);
    expect(unit.repository.leaf).toBeInstanceOf(Leaf);
    expect(unit.read()).toBe('live:value');
    expect(() => unitRef.get(Repository)).toThrow(/exposed dependency/);
    expect(() => unitRef.get(Leaf)).toThrow(/exposed dependency/);
    const typedSubject: Service = unit;
    // @ts-expect-error Composition preserves the subject type.
    const invalidSubject: { missingMethod(): void } = unit;
    // @ts-expect-error Selective exposure belongs to sociable builders only.
    const invalidBuilder = TestBed.solitary(Service).expose;
    expect(typedSubject).toBe(unit);
    expect(invalidSubject).toBe(unit);
    expect(invalidBuilder).toBeUndefined();
  });

  it('keeps variadic selective exposure separate from composed overrides', async () => {
    const selective = TestBed.sociable(EmptyLeafRoot).expose(EmptyLeaf, AnotherEmptyLeaf);
    const composed = TestBed.sociable(Service);
    const exposed = await selective.compile();
    const overridden = await composed
      .mock(Leaf)
      .impl((stub) => ({ prefix: stub().mockReturnValue('mock:') }))
      .compile();
    // @ts-expect-error Select all real classes before configuring an override.
    expect(selective.mock(Leaf).final({}).expose).toBeUndefined();
    // @ts-expect-error Selective mode excludes recursive composition.
    const invalidCompose = selective.compose;
    // @ts-expect-error Choose selective exposure before declaring a boundary.
    const invalidExpose = composed.mock(Leaf).final({}).expose;
    expect(invalidCompose).toBeUndefined();
    expect(invalidExpose).toBeUndefined();
    expect(() => {
      // @ts-expect-error Selective mode requires at least one dependency.
      TestBed.sociable(Service).expose();
    }).toThrow('Selective exposure requires at least one dependency');
    expect(exposed.unit.leaf).toBeInstanceOf(EmptyLeaf);
    expect(exposed.unit.anotherLeaf).toBeInstanceOf(AnotherEmptyLeaf);
    expect(overridden.unit.repository).toBeInstanceOf(Repository);
    expect(overridden.unit.repository.leaf).not.toBeInstanceOf(Leaf);
    expect(overridden.unit.read()).toBe('mock:value');
    expect(overridden.unitRef.get(Leaf).prefix).toHaveBeenCalledTimes(1);
  });

  it('offers composition boundaries and selective exposure on a new sociable builder', () => {
    const builder = TestBed.sociable(Service);
    expect(typeof builder.compile).toBe('function');
    expect(typeof builder.mock).toBe('function');
    expect(typeof builder.expose).toBe('function');
    // @ts-expect-error Recursive composition is the default.
    expect(builder.compose).toBeUndefined();
  });
});
