import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { inject, injectable, named } from 'inversify';
import { TestBed } from '@suites/unit';

@injectable()
class Exchange {
  currency(): string {
    return 'live';
  }
}

@injectable()
class Price {
  readonly currencyAtConstruction: string;

  constructor(
    @inject(Exchange) @named('billing') readonly billing: Exchange,
    @inject(Exchange) @named('display') readonly display: Exchange
  ) {
    this.currencyAtConstruction = billing.currency();
  }
}

@injectable()
class Catalog {
  constructor(@inject(Price) readonly price: Price) {}
}

it('selects a final and a generated mock by qualifier inside a real collaborator', async () => {
  const billing = { currency: vi.fn(() => 'USD') } satisfies Exchange;
  const { unit, unitRef } = await TestBed.sociable(Catalog)
    .expose(Price)
    .final(Exchange, billing, { named: 'billing' })
    .mock(Exchange, { named: 'display' })
    .compile();
  const display = unitRef.get(Exchange, { named: 'display' });
  display.currency.mockReturnValue('EUR');

  expect(unit.price).toBeInstanceOf(Price);
  expect(unit.price.billing).toBe(billing);
  expect(unit.price.currencyAtConstruction).toBe('USD');
  expect(unit.price.display).toBe(display);
  expect(unit.price.display.currency()).toBe('EUR');
  expect(() => unitRef.get(Exchange, { named: 'billing' })).toThrow(/ER040/);
});

it('can supply a final before a solitary root constructor runs', async () => {
  const billing = { currency: () => 'CAD' };
  const { unit, unitRef } = await TestBed.solitary(Price)
    .final(Exchange, billing, { named: 'billing' })
    .mock(Exchange, { named: 'display' })
    .compile();

  expect(unit.billing).toBe(billing);
  expect(unit.currencyAtConstruction).toBe('CAD');
  expect(unit.display).toBe(unitRef.get(Exchange, { named: 'display' }));
});
