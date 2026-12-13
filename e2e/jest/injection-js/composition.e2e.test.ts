import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { Injectable } from 'injection-js';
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

describe('default sociable composition', () => {
  it('mocks an undecorated class without inspecting its constructor', async () => {
    class External {
      constructor(readonly settings: string) {}
    }
    @Injectable()
    class Subject {
      constructor(readonly external: External) {}
    }
    const { unit, unitRef } = await TestBed.sociable(Subject).compile();
    expect(unit.external).toBe(unitRef.get(External));
    expect(unit.external).not.toBeInstanceOf(External);
  });

  it('constructs the discovered class graph recursively', async () => {
    const { unit, unitRef } = await TestBed.sociable(Service).compile();
    expect(unit.repository).toBeInstanceOf(Repository);
    expect(unit.repository.leaf).toBeInstanceOf(Leaf);
    expect(unit.read()).toBe('live:value');
    expect(() => unitRef.get(Repository)).toThrow(/exposed dependency/);
    expect(() => unitRef.get(Leaf)).toThrow(/exposed dependency/);
    const invalid = () => {
      // @ts-expect-error Composition preserves the subject type.
      unit.missingMethod();
      // @ts-expect-error Selective exposure belongs to sociable builders only.
      TestBed.solitary(Service).expose(Leaf);
    };
    expect(invalid).toBeDefined();
  });
  it('retains explicit override chains and excludes selective exposure', async () => {
    const composed = TestBed.sociable(Service);
    const selective = TestBed.sociable(Service).expose(Repository);
    const overridden = await composed
      .mock(Leaf)
      .impl((stub) => ({ prefix: stub().mockReturnValue('mock:') }))
      .compile();
    // @ts-expect-error Choose selective exposure before declaring a boundary.
    const invalidExpose = composed.mock(Leaf).final({}).expose;
    // @ts-expect-error Select all real classes before configuring an override.
    expect(selective.mock(Leaf).final({}).expose).toBeUndefined();
    // @ts-expect-error Selective mode excludes recursive composition.
    const invalidCompose = selective.compose;
    expect(invalidExpose).toBeUndefined();
    expect(invalidCompose).toBeUndefined();
    expect(overridden.unit.repository).toBeInstanceOf(Repository);
    expect(overridden.unit.repository.leaf).not.toBeInstanceOf(Leaf);
    expect(overridden.unit.read()).toBe('mock:value');
    expect(overridden.unitRef.get(Leaf).prefix).toHaveBeenCalledTimes(1);
  });
});
