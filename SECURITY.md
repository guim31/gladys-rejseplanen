# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

The integration stores one secret, the Rejseplanen API key (`accessId`), in the
Gladys configuration (a `secret` field, never shown back in the interface). It
sends it only to `www.rejseplanen.dk` over HTTPS, in the query string the API
requires, and never writes it to a log, an error message or `/data`. It writes
a single file, `/data/watch.json`: the watched stops and their filters, the
cancellations already announced to the scenes (forgotten after 48 hours) and
the request counter of the month. It opens no port.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the Rejseplanen service the integration talks to.
