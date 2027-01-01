import { github } from "better-auth/social-providers"
import { Config } from "effect"
import * as OAuthLogin from "../src/oauth-login.ts"

export const GithubLogin = OAuthLogin.make("Github", { title: "GitHub" })

export const GithubLoginLayer = OAuthLogin.layer(GithubLogin, {
  provider: OAuthLogin.credentials("GITHUB").pipe(Config.map(github)),
  identify: OAuthLogin.verifiedEmail,
})
