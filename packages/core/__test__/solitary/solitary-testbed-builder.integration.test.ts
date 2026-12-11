import type { Type } from '@suites/types.common';
import { TestToken } from '../test-token.js';
import type { TestBedBuilder, UnitTestBed } from '../../src.js';
import { UnitMocker, SolitaryTestBedBuilder } from '../../src.js';
import {
  ArbitraryClassFive,
  ArbitraryClassFour,
  ArbitraryClassOne,
  ArbitraryClassTwo,
  ClassUnderTest,
  FakeDIAdapter,
} from './assets/integration.assets.js';

const MockedFromBuilder = Symbol.for('MockedFromBuilder');
const MockedFromMocker = Symbol.for('MockFromMocker');
const symbolIdentifier = Symbol.for('TOKEN_METADATA');

describe('Solitary TestBed Builder Integration Test', () => {
  let underTest: TestBedBuilder<ClassUnderTest>;
  const loggerMock = { warn: jest.fn() } as Partial<Console>;

  // It's a mark for a function that mocks the mock function, don't be confused by the name
  const mockFunctionMockOfBuilder = jest.fn(() => MockedFromBuilder);
  const mockFunctionMockOfMocker = jest.fn(() => MockedFromMocker);

  beforeAll(() => {
    underTest = new SolitaryTestBedBuilder<ClassUnderTest>(
      Promise.resolve({
        mock: mockFunctionMockOfBuilder,
        stub: jest.fn,
      }),
      new UnitMocker(Promise.resolve(mockFunctionMockOfMocker), Promise.resolve(FakeDIAdapter)),
      ClassUnderTest,
      loggerMock as Console
    );
  });

  describe('creating a testbed builder with some mock overrides', () => {
    let unitTestBed: UnitTestBed<ClassUnderTest>;

    beforeAll(async () => {
      unitTestBed = await underTest
        .mock(ArbitraryClassTwo)
        .mock(ArbitraryClassFour)
        .mock('ANOTHER_TOKEN')
        .mock(symbolIdentifier, { key: 'value' })
        .final<string>('STRING_TOKEN', 'ARBITRARY_STRING')
        .final('TOKEN_WITH_UNDEFINED', 'SOME_VALUE')
        .compile();
    });

    describe('override the dependencies from the builder, and leave the rest for the dependencies mocked', () => {
      it.each([
        [ArbitraryClassOne.name, undefined, MockedFromMocker, ArbitraryClassOne],
        [ArbitraryClassTwo.name, undefined, MockedFromBuilder, ArbitraryClassTwo],
        [ArbitraryClassFive.name, undefined, MockedFromMocker, ArbitraryClassFive],
        [
          'custom string-based token with metadata',
          { metadataKey: 'value' },
          MockedFromMocker,
          'ArbitraryClassSix',
        ],
        [ArbitraryClassFour.name, undefined, MockedFromBuilder, ArbitraryClassFour],
        ['custom string-based token with function', undefined, MockedFromBuilder, 'ANOTHER_TOKEN'],
        ['custom symbol-based token', { key: 'value' }, MockedFromBuilder, symbolIdentifier],
        [ArbitraryClassFive.name, undefined, MockedFromMocker, ArbitraryClassFive],
      ])(
        'should return a mock or a value for %p, with metadata %p mocked from %p',
        (
          name: string,
          metadata: undefined | unknown,
          expectedResult: Type | string | symbol,
          dependency: Type | string | symbol
        ) => {
          const stubbedInstance = unitTestBed.unitRef.get(dependency as never, metadata as never);
          expect(stubbedInstance).toEqual(expectedResult);
        }
      );
    });

    it('should return an instance of the unit', () => {
      expect(unitTestBed.unit).toBeInstanceOf(ClassUnderTest);
    });

    it('keeps sibling mock and final declarations isolated when compiling concurrently', async () => {
      const ready = { print: () => 'ready' };
      const [original, mocked, finalized] = await Promise.all([
        underTest.compile(),
        underTest.mock(ArbitraryClassTwo).compile(),
        underTest.final(ArbitraryClassTwo, ready, { named: 'only' }).compile(),
      ]);

      expect(original.unitRef.get(ArbitraryClassTwo)).toBe(MockedFromMocker);
      expect(mocked.unitRef.get(ArbitraryClassTwo)).toBe(MockedFromBuilder);
      expect(finalized.unit.getArguments()[1]).toBe(ready);
      expect(finalized.unit.getArguments()[2]).toBe(ready);
      expect(() => finalized.unitRef.get(ArbitraryClassTwo)).toThrow('faked dependency');
    });

    it('injects a supplied undefined value before construction', async () => {
      const compiled = await underTest
        .final<undefined>('TOKEN_WITH_UNDEFINED', undefined)
        .compile();
      expect(compiled.unit.getArguments()[5]).toBeUndefined();
      expect(() => compiled.unitRef.get('TOKEN_WITH_UNDEFINED')).toThrow('faked dependency');
    });

    it('formats an unused qualified final without invoking token coercion or qualifier getters', async () => {
      const warn = jest.fn();
      const builder = new SolitaryTestBedBuilder(
        Promise.resolve({ mock: mockFunctionMockOfBuilder, stub: jest.fn }),
        new UnitMocker(Promise.resolve(mockFunctionMockOfMocker), Promise.resolve(FakeDIAdapter)),
        ClassUnderTest,
        { ...console, warn }
      );
      const coercion = jest.fn(() => {
        throw new Error('unsafe token coercion');
      });
      class OpaqueToken extends TestToken {
        readonly [Symbol.toPrimitive] = coercion;
      }
      const metadata = {
        get named() {
          return coercion();
        },
      };
      await builder.final(new OpaqueToken('unused'), {}, metadata).compile();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/WR001.*Unused final.*named/));
      expect(coercion).not.toHaveBeenCalled();
    });

    it('should log a warning indicating the dependency was not found when mocking missing dependency', async () => {
      await underTest.mock('does-not-exists').compile();

      expect(loggerMock.warn).toHaveBeenCalledWith(
        expect.stringContaining("WR001): Unused mock override for 'does-not-exists'")
      );
    });
  });
});
