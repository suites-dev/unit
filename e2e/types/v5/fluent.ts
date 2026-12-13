import type {} from '@suites/doubles.jest/unit';
import { TestBed, type Mocked } from '@suites/unit';

class Service {
  name = 'service';
  read(): string {
    return '';
  }
}

class Clock {}
class Repository {}
abstract class AbstractRepository {}

class Subject {
  run(): number {
    return 1;
  }
}

const selective = TestBed.sociable(Subject)
  .expose(Service)
  .expose(Clock)
  .expose(Repository)
  .mock(Service)
  .impl((stub) => ({ read: stub().mockReturnValue('yes') }));
const composed = TestBed.sociable(Subject)
  .mock(Service)
  .final({ read: () => 'yes' });

TestBed.sociable(Subject).expose(Service, Clock, Repository).compile();
const first = TestBed.sociable(Subject).expose(Service);
// @ts-expect-error Each additional exposure needs a concrete class.
first.expose();
// @ts-expect-error String tokens cannot be exposed.
first.expose('port');
// @ts-expect-error Abstract classes are dependency tokens.
first.expose(AbstractRepository);
// @ts-expect-error Finish selecting classes before overriding dependencies.
selective.expose(Clock);
// @ts-expect-error Selective mode does not expose compose().
selective.compose();
// @ts-expect-error Composed mode does not expose expose().
composed.expose(Service);
// @ts-expect-error V5 selective exposure accepts concrete classes, not token bindings.
TestBed.sociable(Subject).expose('port', Service);

async function run() {
  const selected = await selective.compile();
  const recursivelyComposed = await composed.compile();
  const selectedService: Mocked<Service> = selected.unitRef.get(Service);
  const composedService: Mocked<Service> = recursivelyComposed.unitRef.get(Service);
  selectedService.read.mockReturnValue('selected');
  composedService.read.mockReturnValue('composed');
  selected.unit.run();
  recursivelyComposed.unit.run();
  // @ts-expect-error The subject retains its type.
  selected.unit.noSuchMethod();
}

void run;
