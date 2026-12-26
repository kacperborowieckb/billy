# 0158: The license is PolyForm Noncommercial 1.0.0

Status: accepted

Date: 2026-12-26

Issue [#1242](https://github.com/kacperborowieckb/billy/issues/1242), part of the spec [#189](https://github.com/kacperborowieckb/billy/issues/189), which gives the decision.

## Decision

- The repository has the PolyForm Noncommercial License 1.0.0. Personal and other noncommercial use is free. Commercial use needs a separate license from the repository owner.
- [LICENSE](../../LICENSE) is the [plain text of the publisher](https://polyformproject.org/licenses/noncommercial/1.0.0.txt), byte for byte. Nobody edits it. The SHA-256 is `ffcca38841adb694b6f380647e15f17c446a4d1656fed51a1e2041d064c94cc8`.
- A part from another person keeps its own license, for example the [handwriting font](../../packages/pen-paper/src/OFL.txt).

## Why

- A person can run, change, and share their own Billy for free.
- The repository owner can sell commercial use and a hosted Billy.
- It is a known text that lawyers wrote, in plain words.

## Rejected

- **MIT and AGPL.** Both let a competitor host Billy and sell him.
- **FSL.** It lets a company use Billy inside the company for free.

## Consequences

- This is not an open source license in the sense of the Open Source Initiative, so the docs do not call Billy open source.
- A version that a person already has keeps the license that it came with.

## Revisit if

- The hosted product starts, or a company asks for a commercial license.
- Many people send code. Then the repository owner needs the right to sell their part too.
