import { Effect, Result } from "effect"
import { HttpServerRequest } from "effect/http"
import { IpNetwork, NetAddress } from "effect/net"

/** Who to count for a limit. One person has a whole /64 of IPv6 addresses. */
export const getClientNetwork = Effect.map(HttpServerRequest.HttpServerRequest, ({ remoteAddress }) =>
  Result.fromOption(remoteAddress, () => "unknown").pipe(
    Result.flatMap(NetAddress.ipFromString),
    // A server that listens on IPv6 sees an IPv4 address as `::ffff:192.0.2.1`.
    Result.map((ip) => NetAddress.toCanonical(ip)),
    Result.flatMap((ip) => IpNetwork.fromAddress(ip, NetAddress.isIpv4Address(ip) ? 32 : 64)),
    Result.match({ onSuccess: IpNetwork.format, onFailure: () => "unknown" }),
  ),
)
