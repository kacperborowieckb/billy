# 0096: A Reviewed Profile can mark a plain string argument as a date or a time

Status: accepted

Date: 2026-12-07

Issue [#477](https://github.com/kacperborowieckb/billy/issues/477), follow-up of [#455](https://github.com/kacperborowieckb/billy/issues/455) and [#468](https://github.com/kacperborowieckb/billy/pull/468). The repository owner decided on 2026-12-01 to merge #468 with the limit that this record removes, and on 2026-12-07 that Calendar use cases such as "plan my week" come from general primitives, not from a dedicated feature. The current rules are in the [Approvals and trust](../areas/approvals-and-trust.md) and [MCP Connections](../areas/mcp-connections.md) area docs.

It supersedes these rules. All other rules of the named records stay in force.

- [0073](archive/0073-bounded-read.md), "Decision": "Every other declaration is not bounded: a plain string, ...". A plain string that the Reviewed Profile marks as a date, a date and time, or a time is now bounded when its value passes the check of that format.
- [0073](archive/0073-bounded-read.md), "Known limits": the third limit (a read of the Google Calendar server with a start or an end time is not bounded) is removed for `list_events`.
- [0073](archive/0073-bounded-read.md), "Rejected options": "Let the Operator mark a plain string as a date in the Reviewed Profile." This record takes that option.

## Facts that the decision uses

- The public tool list of the Google Calendar server (read again on 2026-12-07) declares `startTime` and `endTime` of `list_events` and `suggest_time` as `type` `string`, with no `format`. Their descriptions ask for an ISO 8601 time, for example `2026-04-30T10:00:00`, with an offset only when the user stated one.
- The pin of `list_events` in the profile is the fingerprint of the live definition of 2026-12-07.
- `suggest_time` requires `attendeeEmails`, an array of texts. So no call of it sends only Bounded values, with or without a mark. Its pin also differs from the live definition of 2026-12-07.
- A pin covers the input schema (0048). So the Operator reads the declaration and the description of each argument when the Operator reviews a pin.

## Decision

- A tool of a Reviewed Profile can have `timeArguments`: a map from an argument name to `date`, `date-time`, or `time`. Only a tool with a pin can have it. The catalog check refuses it on a tool with no pin, and the Schema refuses an empty map and any other format.
- A marked argument is bounded when the pinned input schema declares it with the `type` `string`, with no `$ref` and no combined schema, and its value passes the same check as a declared `format` of that name. One function does the check for both (`isTimeOfFormat` in `bounded-value.ts`).
- A declared `format` stays bounded without a mark. A mark never makes a value bounded that fails the check of its format.
- The Google Calendar profile marks `startTime` and `endTime` of `list_events` as `date-time`. So the Brief and each `untrusted` run can read the events of a time range with no Pending Approval.
- `suggest_time` has no mark. A mark there changes no decision, because of `attendeeEmails`, and its pin needs a new review first.

## Why

The rule of 0073 trusts the reviewed definition, not the value. A mark keeps that: the Operator decides from the reviewed definition that an argument holds a time, and code still checks each value against a fixed pattern. The value that leaves Billy is the same as for a declared `format`, so it carries the same few bits.

A server often declares a time as a plain string and gives the format only in the description. Without a mark, the common read "the events of this week" after outside text needs a tap or is denied, so a Brief cannot plan a day or a week from the calendar.

The mark is a field of the profile for any pinned tool, so a later server needs only a profile change.

## Rejected options

- **Accept each string that looks like a date.** As in 0073: the decision then comes from the value, not from the reviewed definition.
- **One list of marked names with one format for all.** A date and a date and time have different checks. A wrong format then accepts a value that the server reads in another way.
- **Mark `suggest_time` too.** It changes no decision today and needs a pin that the Operator has not reviewed.

## Known limits

- The mark trusts the review of the Operator. A wrong mark on an argument that the server reads as a text still lets only values of the format out.
- A time without an offset leaves the time zone to the server. The value is still a fixed shape.
- `timeZone` and `orderBy` of `list_events` are plain strings with no mark. A read that sets them is not bounded.
- The Brief test uses a fake calendar server that declares the times as plain strings, as the real server does, and a scripted model. No real model and no real server ran a bounded read of a time range.

## Revisit if

- A server declares a time with a format that this check does not cover, for example a date with no day.
- A mark for another fixed shape is needed, for example an IANA time zone name.

## Rollback

A version before this decision refuses a profile with the key `timeArguments`. Remove the key from each profile before a rollback. No stored data depends on it.
