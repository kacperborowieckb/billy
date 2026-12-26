# 0130: Billy's Chrome does not sign its requests in the first version, and Billy is an honest visitor

Status: accepted

Date: 2026-12-22

Issue [#1081](https://github.com/kacperborowieckb/billy/issues/1081), part 1 of spec [#1080](https://github.com/kacperborowieckb/billy/issues/1080). Terms follow [CONTEXT.md](../../CONTEXT.md). The built rules are in the area doc [Browser](../areas/browser.md). It is about the engine `computer` of [0128](0128-the-owner-computer-and-the-browser-engine.md). Browser Run always signs its requests, and code cannot change that.

## Decision

1. **Site Identity is what Billy tells a site about itself.** It is a part of the Browser Engine. No caller reads or sets a request header.
2. **The first value is no signature.** Our Chrome sends the normal headers of Chrome. They do not say that software controls it.
3. **Billy is an honest visitor:**
   - It never says that it is a person. When a site asks, the task ends.
   - It solves no CAPTCHA, and it does not change its address, its headers, or its fingerprint to pass a block. A block ends the task as `blocked`.
   - It opens no site on the Instance list of sites that forbid automated use. Amazon is the first entry.
4. **Before Billy uses logins or makes purchases, the repository owner decides again** if Billy signs. An action in the name of the Owner has more weight for a site than a look-up. [0158](0158-form-actions-of-the-browser.md) decides it for forms with no login: Billy still does not sign.

## The risk that we accept

Some sites forbid automated visitors in their terms. With no signature, a site cannot see from a request that software sent it, so this risk is higher than with Browser Run. The first version only looks at public pages, one page at a time, for one Owner who asked. The list of forbidden sites and the rules above keep the risk small. They do not remove it.

## What the trial showed

A trial on 2026-12-22 proved that signing has a place. It is deleted, and it does not ship.

- Our Chrome signed each request with the public test key of RFC 9421 (Web Bot Auth, Ed25519). The test verifier of Cloudflare (`http-message-signatures-example.research.cloudflare.com`) answered "You successfully authenticated as owning the test public key". The same Chrome with no signature got "Your browser does not support HTTP Message Signatures".
- **The code that uses a tab did not change.** The image was different: it had the signing extension and a Chrome policy that installs it. The part that opens the tab was also different: it opened the tab in the default browser context for the signed and the unsigned visit, because of the first fact below. That part is inside the Browser Engine, so no caller of the engine sees it.

Three facts for the later work:

- Chrome does not run an extension in a separate browser context of the DevTools Protocol, so a page there has no signature. When Billy signs, the clean state of each task must come from a new Chrome profile.
- The browser extension example of Cloudflare did not sign in Chrome 159. It uses `await` at the top level of its service worker, and Chrome does not start such a worker. The trial replaced the part that needed it.
- The extension needs some seconds after the start of Chrome. A page that opens before that has no signature. The engine must wait for it.

## Rejected options

- **Sign from the first version.** Only an organization or a business can register an agent in the directory of Cloudflare, so a self-hoster usually cannot. A signature that no site knows gives a site no useful fact.
- **A header or a user agent with the name Billy.** Any software can write it, so it proves nothing, and sites block unknown names.
- **Hide the automation better** (a changed fingerprint, a different address, a CAPTCHA service). It is against the honest-visitor rules.

## Revisit if

- Billy gets logins, purchases, or another `commit` step ([0129](0129-the-browser-task-and-its-step-classes.md)).
- A self-hoster can register an agent, or sites start to accept signed agents that they do not know.
- A site complains, or asks Billy to stop. Add the site to the list first.

## Rollback

To stop unsigned visits, set the engine to `browser-run`.
