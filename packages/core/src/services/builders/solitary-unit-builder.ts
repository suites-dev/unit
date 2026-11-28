import type { DoublesAdapter } from '@suites/types.doubles';
import { UnitWarningCode, type Type } from '@suites/types.common';
import { stringifyIdentifier } from '../functions.static.js';
import { UnitReference } from '../unit-reference.js';
import type { UnitMocker } from '../unit-mocker.js';
import { DependencyContainer, type IdentifierToMockOrFinal } from '../dependency-container.js';
import type { UnitTestBed } from '../../types.js';
import { overrideMethods, type Override, type TestBedBuilder } from './testbed-builder.js';

export class SolitaryTestBedBuilder<TClass> implements TestBedBuilder<TClass> {
  public readonly mock: TestBedBuilder<TClass>['mock'];
  public readonly final: TestBedBuilder<TClass>['final'];

  public constructor(
    private readonly doublesAdapter: PromiseLike<DoublesAdapter>,
    private readonly unitMocker: UnitMocker,
    private readonly targetClass: Type<TClass>,
    private readonly logger: Console
  ) {
    const methods = overrideMethods((entry) => this.configured([entry]));
    this.mock = methods.mock;
    this.final = methods.final;
  }

  private configured(declarations: readonly Override[]): TestBedBuilder<TClass> {
    return {
      ...overrideMethods((entry) => this.configured([...declarations, entry])),
      compile: () => this.compileWith(declarations),
    };
  }

  public compile(): Promise<UnitTestBed<TClass>> {
    return this.compileWith([]);
  }

  private async compileWith(declarations: readonly Override[]): Promise<UnitTestBed<TClass>> {
    const doubles = await this.doublesAdapter;
    const mocks: IdentifierToMockOrFinal[] = [];
    const finals: IdentifierToMockOrFinal[] = [];
    for (const declaration of declarations) {
      const { identifier, metadata } = declaration;
      if (declaration.kind === 'mock') {
        mocks.push([{ identifier, metadata }, doubles.mock()]);
      } else {
        finals.push([{ identifier, metadata }, declaration.value]);
      }
    }

    const overrides = new DependencyContainer([...mocks, ...finals]);
    const { container, instance, resolution } = await this.unitMocker.constructUnit(
      this.targetClass,
      [],
      overrides
    );

    for (const entry of resolution.notFound) {
      const [{ identifier, metadata }] = entry;
      const kind = finals.includes(entry) ? 'final' : 'mock';
      const dependency = stringifyIdentifier(identifier, metadata);
      const root = stringifyIdentifier(this.targetClass, undefined);
      this.logger.warn(
        `Suites warning (${UnitWarningCode.UNUSED_SOLITARY_OVERRIDE}): Unused ${kind} override for ${dependency} in solitary test of ${root}. Remove the override or check its identifier and qualifier.`
      );
    }

    const finalizedTokens = new Set(finals.map(([key]) => key.identifier));
    const finalSites = container.list().filter(([{ identifier, metadata }]) => {
      if (!finalizedTokens.has(identifier)) return false;
      const override = overrides.resolveEntry(identifier, metadata);
      return override !== undefined && finals.includes(override);
    });
    return {
      unit: instance,
      unitRef: new UnitReference(container, [], finalSites),
    };
  }
}
