import { Array, Config, Effect, Predicate, Schema, String } from "effect"
import { SecureRandom } from "effect/crypto"
import { createFirstFactorGroup, type FlowParts, type Group } from "./auth-flow.ts"
import * as AuthMethod from "./auth-method.ts"
import type { AnyPolicy } from "./auth-policy.ts"
import { EmailAddress } from "./login.ts"
import { EmailNotVerifiedError, OAuthLoginFailedError } from "./login-error.ts"

/* oxlint-disable enfect/prefer-option-over-null -- the shape of Better Auth's providers. */

/** What AuthKit needs of a provider. The ones in `better-auth/social-providers` fit. */
export interface OAuthProvider<Tokens, Profile> {
  createAuthorizationURL(input: {
    readonly state: string
    readonly codeVerifier: string
    readonly redirectURI: string
  }): URL | Promise<URL>
  validateAuthorizationCode(input: {
    readonly code: string
    readonly codeVerifier: string
    readonly redirectURI: string
  }): Promise<Tokens | null>
  getUserInfo(tokens: Tokens): Promise<OAuthUser<Profile> | null>
}

export interface OAuthUser<Profile> {
  readonly user: { readonly email?: string | null | undefined; readonly emailVerified: boolean }
  readonly data: Profile
}

/* oxlint-enable enfect/prefer-option-over-null */

const AuthorizationUrl = Schema.Struct({ url: Schema.String })

const Callback = Schema.Struct({ code: Schema.String, state: Schema.String })

export const make = <const Name extends string, Details extends AuthMethod.AnyDetails = Schema.Struct<{}>>(
  name: Name,
  { title = name, ...options }: { readonly title?: string; readonly details?: Details } = {},
) => ({
  ...AuthMethod.make(name, {
    start: { success: AuthorizationUrl },
    confirm: { ...options, payload: Callback, error: [OAuthLoginFailedError, EmailNotVerifiedError] },
  }),
  title,
})

type OAuthMethod<Name extends string, Details extends AuthMethod.AnyDetails> = ReturnType<
  typeof make<Name, Details>
>

type AnyOAuthMethod = OAuthMethod<string, AuthMethod.AnyDetails>

const isOAuthMethod = (method: AuthMethod.AnyMethod): method is AnyOAuthMethod =>
  Predicate.hasProperty(method, "title")

/** `/login/${slug}` is the page that starts the login, and where the provider sends the browser back to. */
const slugOf = ({ name }: { readonly name: string }) => String.kebabCase(name)

/** The OAuth logins of a flow, for a page that offers each of them. */
export function fromFlow<P extends AnyPolicy>(flow: {
  readonly methods: FlowParts["methods"]
  readonly policies: ReadonlyArray<P>
}): ReadonlyArray<{
  readonly slug: string
  readonly title: string
  readonly group: Group<AnyOAuthMethod, P>
}>
export function fromFlow({ methods, policies }: FlowParts): ReadonlyArray<object> {
  return Array.map(Array.filter(methods, isOAuthMethod), (method) => ({
    slug: slugOf(method),
    title: method.title,
    group: createFirstFactorGroup(method, policies),
  }))
}

/** `credentials("GITHUB")` reads `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. */
export const credentials = (prefix: string) =>
  Config.all({
    clientId: Config.String(`${prefix}_CLIENT_ID`),
    clientSecret: Config.String(`${prefix}_CLIENT_SECRET`),
  })

/** For a provider that says whether an address is verified. */
export const verifiedEmail = ({ user: { email, emailVerified } }: OAuthUser<unknown>) =>
  emailVerified && Predicate.isString(email) ? Effect.succeed({ email }) : EmailNotVerifiedError.make({})

const OAuthChallenge = Schema.Struct({ state: Schema.String, codeVerifier: Schema.String })

class ProviderError extends Schema.TaggedError<ProviderError>()("ProviderError", {
  cause: Schema.Defect(),
}) {}

const askProvider = <A>(ask: () => A | PromiseLike<A>) =>
  Effect.tryPromise({
    try: () => Promise.resolve(ask()),
    catch: (cause) => ProviderError.make({ cause }),
  }).pipe(Effect.timeout("10 seconds"))

export const layer = <
  Name extends string,
  Details extends AuthMethod.AnyDetails,
  Tokens,
  Profile,
  LayerError,
  ProviderServices,
  IdentifyServices,
>(
  method: OAuthMethod<Name, Details>,
  options: {
    readonly provider: Effect.Effect<OAuthProvider<Tokens, Profile>, LayerError, ProviderServices>
    /** Whose login this is. The address must be one that the provider vouches for. */
    readonly identify: (
      user: OAuthUser<Profile>,
      tokens: Tokens,
    ) => Effect.Effect<
      { readonly email: string } & Details["Type"],
      OAuthLoginFailedError | EmailNotVerifiedError,
      IdentifyServices
    >
  },
) =>
  AuthMethod.layer(
    method,
    OAuthChallenge,
    Effect.gen(function* () {
      const provider = yield* options.provider
      // oxlint-disable-next-line anti-slop-effect/prefer-yield-service -- only the app knows what its `identify` uses.
      const services = yield* Effect.context<IdentifyServices>()
      const random = yield* SecureRandom.SecureRandom
      const baseUrl = yield* Config.URL("BASE_URL")
      const redirectURI = new URL(`/login/${slugOf(method)}`, baseUrl).href

      const findUser = Effect.fnUntraced(
        function* (code: string, codeVerifier: string) {
          const tokens = yield* askProvider(() =>
            provider.validateAuthorizationCode({ code, codeVerifier, redirectURI }),
          ).pipe(Effect.flatMap(Effect.fromNullishOr))

          const user = yield* askProvider(() => provider.getUserInfo(tokens)).pipe(
            Effect.flatMap(Effect.fromNullishOr),
          )

          return { user, tokens }
        },
        Effect.tapError((error) => Effect.logWarning(`${method.title} did not confirm a login`, error)),
        Effect.catchTag(["ProviderError", "TimeoutError", "NoSuchElementError"], () =>
          OAuthLoginFailedError.make({}),
        ),
      )

      return {
        start: Effect.fnUntraced(function* () {
          const state = yield* random.uuidV4()
          const codeVerifier = `${yield* random.uuidV4()}${yield* random.uuidV4()}`

          const url = yield* askProvider(() =>
            provider.createAuthorizationURL({ state, codeVerifier, redirectURI }),
          ).pipe(Effect.orDie)

          return { challenge: { state, codeVerifier }, success: { url: url.href } }
        }),

        confirm: Effect.fnUntraced(function* ({ code, state }, { state: expected, codeVerifier }) {
          yield* state === expected ? Effect.void : OAuthLoginFailedError.make({})
          const { user, tokens } = yield* findUser(code, codeVerifier)

          const identified = yield* options.identify(user, tokens).pipe(Effect.provideContext(services))

          const email = yield* Schema.decodeEffect(EmailAddress)(identified.email).pipe(
            Effect.catchTag("SchemaError", () => OAuthLoginFailedError.make({})),
          )

          return { ...identified, email }
        }),
      }
    }),
  )

/** Logs in one person and asks no provider, so development needs no credentials. The policies still decide. */
export const layerDevelopment = <Name extends string, Details extends AuthMethod.AnyDetails>(
  method: OAuthMethod<Name, Details>,
  person: { readonly email: string } & Details["Type"],
) =>
  layer(method, {
    provider: Effect.succeed({
      createAuthorizationURL: ({ state, redirectURI }) =>
        new URL(`?${new URLSearchParams({ code: "development", state })}`, redirectURI),
      validateAuthorizationCode: () => Promise.resolve({}),
      getUserInfo: () => Promise.resolve({ user: { email: person.email, emailVerified: true }, data: {} }),
    }),
    identify: () => Effect.succeed(person),
  })
