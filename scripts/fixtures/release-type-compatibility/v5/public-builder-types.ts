import type {} from '@suites/doubles.jest/unit';
import {
  TestBed,
  type SociableTestBedBuilder,
  type TestBedBuilder,
  type UnitTestBed,
} from '@suites/unit';

// @ts-expect-error v5 mock declarations return a configured builder.
import type { MockOverride } from '@suites/unit';

class Service {
  name = 'service';
  read(): string {
    return '';
  }
}

class Subject {
  run(): number {
    return 1;
  }
}

const initial: SociableTestBedBuilder<Subject> = TestBed.sociable(Subject);
const selective = initial.expose(Service);
const composed = TestBed.sociable(Subject);
const selectiveBase: TestBedBuilder<Subject> = selective;
const composedBase: TestBedBuilder<Subject> = composed;

initial.mock(Service);
initial.compile();
const configuredSelective: SociableTestBedBuilder<Subject, 'selective'> = selective.mock(Service);
const configuredComposed: SociableTestBedBuilder<Subject, 'composed'> = composed.final(Service, {
  name: 'composed',
  read: () => 'value',
});

// @ts-expect-error Selective mode cannot transition to recursive composition.
selective.compose();
// @ts-expect-error Configured composition cannot switch to selective exposure.
configuredComposed.expose(Service);
// @ts-expect-error Class-token inference preserves scalar property types.
selective.final(Service, { name: 1, read: () => 'value' });
// @ts-expect-error The final value must supply the class's public members.
selective.final(Service, { read: () => 'value' });
// @ts-expect-error Generated mocks are configured through unitRef after compilation.
configuredSelective.impl(() => ({}));

async function run() {
  const result: UnitTestBed<Subject> = await configuredSelective.compile();
  result.unitRef.get(Service).read.mockReturnValue('selected');
  result.unit.run();
  // @ts-expect-error The subject retains its type.
  result.unit.missing();
}

void run;
void selectiveBase;
void composedBase;
void configuredSelective;
void configuredComposed;
