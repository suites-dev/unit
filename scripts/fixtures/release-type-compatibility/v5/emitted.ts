import type {} from '@suites/doubles.jest/unit';
import { Service, composed, selective, sociable, solitary, withMock } from './declarations/helpers';

const supplied = { name: 'supplied', read: () => 'value' } satisfies Service;

solitary().final(Service, supplied).compile();
sociable().compile();
selective().mock('gateway').compile();
composed().final(Service, supplied).compile();
withMock().compile();
withMock().forbid('external').compile();
withMock().final('config', { retries: 3 }).compile();

// @ts-expect-error Emitted selective declarations do not expose compose().
selective().compose();
// @ts-expect-error Configured composition cannot switch to selective exposure.
composed().expose(Service);
// @ts-expect-error Emitted declarations preserve the dependency's public value type.
withMock().final(Service, { name: 1, read: () => 'value' });
// @ts-expect-error Generated mocks have no implementation selector.
withMock().impl(() => ({}));
// @ts-expect-error A final declaration requires both an identifier and a value.
withMock().final(supplied);
// @ts-expect-error Only recursive composition supports forbid().
selective().forbid(Service);
