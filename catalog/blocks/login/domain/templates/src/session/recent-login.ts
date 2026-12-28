import { DateTime, Duration } from "effect"

export const RECENT_LOGIN_DURATION = Duration.minutes(10)

export const isRecentLogin = ({
  loggedInAt,
  now,
}: {
  readonly loggedInAt: DateTime.Utc
  readonly now: DateTime.Utc
}) => DateTime.isGreaterThan(loggedInAt, DateTime.subtractDuration(now, RECENT_LOGIN_DURATION))
