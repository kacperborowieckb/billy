**🟡 Ready for you · Risk: low | medium | high · Door: two-way | one-way (why)**

<!-- Status: ✅ Merged by agent, 🟡 Ready for you, or ⏸ Parked. Keep one risk value; tiers are in docs/agents/merge-policy.md. A one-way door links the owner's approval. -->

State in one or two sentences, in product words, what changes for the Owner or the Operator.

|  |  |
| --- | --- |
| **Proof** | Decisive results: the tests of the change, the `Verify` check, and the control CLI proof for app behavior |
| **Not proven** | Gaps that affect the merge, with the reason, or none |
| **Decide** | **1.** Question **a ★** recommended option **b** other option (delete the row when there is nothing to decide) |
| **You** | What the repository owner must do, or nothing |
| **Cleanup** | none, done, or needed: #issue with a testable Ready when |

<!-- System map: when the change touches two or more parts or changes how they connect, add a Mermaid flowchart of the changed parts and their direct neighbours. Use the part names of the folds below. -->

<details><summary><b>Why</b></summary>

Why this change is needed.
</details>

<details><summary><b>Part name</b>: what the Owner or Operator notices</summary>

Before, after, why, and the risk. One fold for each changed part.
</details>

<details><summary><b>Testing in detail</b></summary>

Commands run and results, checks omitted, and failures the change did not cause. Explain each changed test expectation.
</details>

<details><summary><b>System recap</b></summary>

How the change uses, extends, or adds existing parts. When a primitive, workspace, or decision changes, update the catalog, decision links, and verification targets and guides that the change affects, in the same PR. When routes change, update the generated Feature Map. State why any of these do not apply.
</details>

<details><summary><b>Files</b>, grouped by part</summary>

</details>
