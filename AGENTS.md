# Agent task map

- Setup, verification, PRs, and issue triage: [CONTRIBUTING.md](CONTRIBUTING.md). CI runs the full verification. Before handoff, run the tests of what you changed; the push hook runs the fast checks (`pnpm verify:push`).
- Toolchain changes: [repository foundation decision](docs/decisions/0001-repository-foundation.md) and `.agents/skills/turborepo/SKILL.md`.
- External actions and approval questions: [decision 0037](docs/decisions/0037-agent-merge-and-automations.md).
- Repository config for army skills (merge policy, sweeps): [docs/agents](docs/agents/merge-policy.md). Rate every PR's tier and merge by the merge policy.
- Proving app behavior in `apps/agent`: `.agents/skills/control-billy/SKILL.md`.
- JavaScript, TypeScript, lint, and format changes: `.agents/skills/ultracite/SKILL.md`.
- Motion in the Expo app (animations, gestures, sheets, haptics): `.agents/skills/animate-expo/SKILL.md`. Take curves and durations from [@repo/tokens](packages/tokens/README.md): where the skill's tables and a token disagree, the token wins (press feedback is `duration-quick`, not the recipe's 120ms). Spring configs come from the skill.
- Widgets and Live Activities: `expo-widgets` with Expo UI first ([decision 0043](docs/decisions/0043-mobile-app-stack.md)). Hand-written Swift targets and native modules follow `.agents/skills/write-swift/SKILL.md`. Its note that Swift 6.4 has not shipped is out of date (6.4.3 is released): its ⚠ rows are usable when the project's toolchain is Swift 6.4 or later.
- Interaction polish and design review of components we draw: `.agents/skills/emil-design-eng/SKILL.md`, `.agents/skills/apple-design/SKILL.md`. Review motion code with `.agents/skills/review-animations/SKILL.md`.
- Marketing site: [apps/site](apps/site/README.md) and [decision 0026](docs/decisions/0026-marketing-site-stack.md).
- Launch video (Remotion): [apps/launch-video](apps/launch-video/README.md).
- Design tokens, component contracts, and accessibility rules: [design direction](docs/product/design-direction.md), [component contracts](docs/product/components.md), and [@repo/tokens](packages/tokens/README.md).
- Current rules of a product area, before its decision records: [docs/areas](docs/areas/README.md). A behavior change updates its area doc in the same PR.
- Before a task that adds or changes code: read [the primitives catalog](docs/primitives/catalog.json), reuse the primitive that already does the job, and read its `docs` before you change it.
- Adding, changing, or removing a workspace or primitive, or adding or superseding a decision: in the same change, update what the change affects in [the primitives catalog](docs/primitives/README.md) and the [verification targets and guides](docs/verification/README.md). A decision that changes nothing that a target or guide describes needs no verification change. Add real control CLI proof and generated route maps with the first application that needs them.

## Learning more about Effect

This repository uses the Effect TypeScript library.

Before you write Effect code, read all of `apps/agent/node_modules/effect/AGENTS.md`. Follow its links when required.

If the guide does not cover an Effect API or concept, search the source code in `apps/agent/node_modules/effect/src`.
