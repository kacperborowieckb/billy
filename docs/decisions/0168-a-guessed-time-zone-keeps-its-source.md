# 0168: A guessed time zone keeps its source

Status: accepted

Date: 2026-12-28

Issue [#1289](https://github.com/kacperborowieckb/billy/issues/1289), part of the spec [#1286](https://github.com/kacperborowieckb/billy/issues/1286). The current rules are in [Schedules and proactivity](../areas/schedules-and-proactivity.md#time-and-time-zone).

## Decision

1. **Billy starts with a guess.** The first Owner gets the zone of the computer that makes the claim link. An invited friend gets the stored zone of the Owner who invited them. With no such zone, Billy asks one time.
2. **The stored zone keeps its source**: `guess`, `connection`, or `owner`. `guess` is written only when no zone is stored. `connection` replaces only `guess`. `owner` replaces each source, also when the Owner says the same zone as the guess.
3. **The Connect page corrects a guess.** The Edge reads the zone that Cloudflare gives with the request (`request.cf.timezone`), only after the Owner proof is valid. The page has no script. When the zone differs, Billy sends one line with the zone and the local time.
4. **The inviter is the oldest Owner who did not join with an invite.** Only the Operator can make an invite, and an invite stores no Owner Id. The zone is read at the tap, so it is the present zone of the inviter.
5. **A zone from before this change is a zone that the Owner stated.** Each stored row already has the source `owner`, so the Personal Agent needs no migration.

## Reasons

- A question about the city delays the first result, and a guess is right for most Owners.
- The source keeps the words of the Owner safe from each automatic change.
- The line shows the local time, so the Owner sees a wrong zone at once.

## Rejected options

- **Always ask for the city.** It is one more question before the first result.
- **A page only to detect the zone.** It is one more step for each Owner.
- **A script on the Connect page that reads the zone of the browser.** It is more exact for a user of a VPN, but the page that takes sign-ins and API keys stays free of scripts.
- **A question in `invite add` for the inviter or the zone.** The Operator is the only inviter, so the Directory can find them.

## Known limits

- The zone of a VPN can be wrong. The line tells the Owner how to correct it.
- A setup on a server gives the zone of the server, often `UTC`. It is a guess, so the first Connect page or the words of the Owner correct it.
- A one-time Reminder kept its instant when the zone changed. [0170](0170-the-onboarding-is-one-chat.md) changes this when the replaced zone is a `guess`.
- A later connection from another place changes nothing, so travel changes nothing.

## Review

Look at this again when Owners often correct the zone of the connection, or when the phone app gives a zone.

## Rollback

Go back to the earlier version only after each `time_zone` row with the source `guess` or `connection` is set to `owner`, because the earlier code refuses these two sources. The column `setup_time_zone` can stay.
