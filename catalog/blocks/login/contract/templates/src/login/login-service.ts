import * as AuthFlow from "@repo/auth-kit/auth-flow"
import { TwoFactorLogin, TwoFactorPolicy } from "../two-factor/two-factor-login.ts"
import { EmailLogin } from "./email-login.ts"
import { AllowedDomainPolicy, RegistrationPolicy } from "./login-policies.ts"

export class LoginService extends AuthFlow.Service<LoginService>()("LoginService", {
  methods: [EmailLogin, TwoFactorLogin],
  policies: [AllowedDomainPolicy, RegistrationPolicy, TwoFactorPolicy],
}) {}
