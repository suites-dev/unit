import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { TestBed } from '@suites/unit';
import { describe, expect, it } from 'vitest';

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
  it('extends a selective branch without changing its previous selections', async () => {
    const repositoryOnly = TestBed.sociable(Service).expose(Repository);
    const withLeaf = repositoryOnly.expose(Leaf);
    const original = await repositoryOnly.compile();
    const chained = await withLeaf.compile();

    expect(original.unit.repository).toBeInstanceOf(Repository);
    expect(original.unit.repository.leaf).not.toBeInstanceOf(Leaf);
    expect(chained.unit.repository).toBeInstanceOf(Repository);
    expect(chained.unit.repository.leaf).toBeInstanceOf(Leaf);
    expect(chained.unit.read()).toBe('live:value');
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
