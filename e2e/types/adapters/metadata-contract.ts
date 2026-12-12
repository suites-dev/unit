import type { IdentifierMetadataRegistry, InjectableIdentifierRegistry } from '@suites/types.di';
import type { InjectionToken } from 'injection-js';

type ExpectNever<T extends never> = T;
type NestMetadata = ExpectNever<IdentifierMetadataRegistry['nestjs']>;
type InjectionMetadata = ExpectNever<IdentifierMetadataRegistry['injectionjs']>;

const named: IdentifierMetadataRegistry['inversify'] = { named: 'primary' };
declare const pricing: InjectionToken<number>;
const token: InjectableIdentifierRegistry<number>['injectionjs'] = pricing;
