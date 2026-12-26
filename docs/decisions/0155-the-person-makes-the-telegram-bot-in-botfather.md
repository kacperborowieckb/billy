# 0155: The person makes the Telegram bot in BotFather

Status: accepted

Date: 2026-12-26

Issue [#1239](https://github.com/kacperborowieckb/billy/issues/1239), part of the spec [#189](https://github.com/kacperborowieckb/billy/issues/189), which gives the decision. The current rules are in [Self-hosting](../areas/self-hosting.md#setup).

## Decision

The person makes their own bot in BotFather and pastes its token into setup. Setup checks the token with Telegram at once. The token goes only to Telegram and to the Worker of the person, as a secret.

## Why

- Only the person and their Worker can read the messages of the bot.
- It is one message to BotFather and one paste.

## Rejected

- **Telegram Managed Bots.** A manager bot of the project makes the bot with fewer steps. But the manager bot can read the token of each bot at any time, so one leaked token of the project opens the chats of every person.

## Consequences

- The Connect buttons of services need one more optional step in BotFather, `/setdomain`. The last screen of setup shows it.
- Setup cannot delete the bot. The last screen of the delete says how.
