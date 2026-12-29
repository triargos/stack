/** Logins that one network may start. */
export const LOGIN_STARTS = { limit: 30, window: "15 minutes" } as const

/** Confirms of one started login. */
export const LOGIN_CONFIRMS = { limit: 5, window: "15 minutes" } as const

/** Confirms of one person's second factor, right ones too: counted before the check, so that parallel ones count. */
export const SECOND_FACTOR_CONFIRMS = { limit: 20, window: "1 day" } as const
