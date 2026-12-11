import 'reflect-metadata';
import { expect, it, jest } from '@jest/globals';
import { Injectable } from '@nestjs/common';
import { TestBed } from '@suites/unit';

@Injectable()
class PaymentGateway {
  constructor() {
    throw new Error('The real payment gateway was constructed');
  }

  charge(): string {
    return 'live receipt';
  }
}

@Injectable()
class Checkout {
  constructor(readonly payments: PaymentGateway) {}

  pay(): string {
    return this.payments.charge();
  }
}

it('configures a generated mock before the first checkout call', async () => {
  const configured = TestBed.sociable(Checkout).mock(PaymentGateway);
  // @ts-expect-error A mock declaration returns the configured builder.
  expect(configured.impl).toBeUndefined();
  const { unit, unitRef } = await configured.compile();
  const payments = unitRef.get(PaymentGateway);
  payments.charge.mockReturnValue('receipt-1');

  expect(unit.payments).toBe(payments);
  expect(unit.pay()).toBe('receipt-1');
  expect(payments.charge).toHaveBeenCalledTimes(1);
});

@Injectable()
class Purchase {
  readonly receipt: string;

  constructor(readonly payments: PaymentGateway) {
    this.receipt = payments.charge();
  }
}

@Injectable()
class PurchaseOrder {
  constructor(readonly purchase: Purchase) {}
}

it('injects an exact final value before constructing a nested collaborator', async () => {
  const payments = { charge: jest.fn(() => 'prepaid') } satisfies PaymentGateway;
  const { unit, unitRef } = await TestBed.sociable(PurchaseOrder)
    .final(PaymentGateway, payments)
    .compile();

  expect(unit.purchase).toBeInstanceOf(Purchase);
  expect(unit.purchase.payments).toBe(payments);
  expect(unit.purchase.receipt).toBe('prepaid');
  expect(payments.charge).toHaveBeenCalledTimes(1);
  expect(() => unitRef.get(PaymentGateway)).toThrow(/ER040/);
});

it('requires a token and compatible value for a final declaration', () => {
  const defineInvalidOverrides = () => {
    const builder = TestBed.solitary(Checkout);
    // @ts-expect-error The value alone does not identify the dependency.
    builder.mock(PaymentGateway).final({ charge: () => 'paid' });
    // @ts-expect-error The supplied method must return a string.
    builder.final(PaymentGateway, { charge: () => 12 });
  };
  expect(typeof defineInvalidOverrides).toBe('function');
});
