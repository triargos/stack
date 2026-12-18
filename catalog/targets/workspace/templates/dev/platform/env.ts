import type * as Output from 'alchemy/Output';
import type * as Redacted from 'effect/Redacted';

export type EnvValue = string | Redacted.Redacted<string>;

// Variables for the app's environment, as the stack declares them: an Output resolves once the resource behind it does.
export type Env = Readonly<Record<string, EnvValue | Output.Output<EnvValue>>>;
