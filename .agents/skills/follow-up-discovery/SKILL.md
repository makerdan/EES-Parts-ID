---
name: follow-up-discovery
description: "Discover and consolidate project-specific follow-up candidates during app work and at task completion. Use in ongoing discovery mode for gaps encountered in the current work, or in manual mode for a broader project pass that also examines existing draft and suggested tasks for trends, duplicates, and groupings. Produces reviewable proposals, not automatic implementation or backlog mutation."
---

# Follow-up Discovery

## Purpose and boundaries

Notice worthwhile follow-ups continuously during app work, consolidate before
presentation, and leave execution to user approval and the project's task workflow.
No theme requires a task. A run may produce no proposals.

This is a discovery and synthesis skill, not a replacement for:
- `follow-up-tasks`: native draft delivery, admission, and execution routing.
- `task-triage`: authorized cleanup, consolidation, and prioritization of a backlog.
- Focused audit skills: deeper investigation of a particular concern.

Use canonical custom skill sources under `.agents` when invoking these companions.
If they are unavailable, do not substitute copied definitions or invent their
contracts. Present proposals in chat and state the unavailable delivery step.
Do not bypass existing dedicated follow-up routes, admission rules, or limits.

## Activation

Two modes share one candidate pool for the current project:

**Ongoing discovery:** While working on an app, notice specific gaps in the
workflows and code already being touched. Reconcile candidates before presenting
follow-ups at a natural stopping point, including completion or merge.
Do not scan the whole app after each change, interrupt routine work with repeated
suggestions, or recursively generate follow-ups from the act of drafting tasks.
An urgent discovered risk can be surfaced immediately.

**Manual discovery:** When explicitly asked to run this skill, generate follow-ups,
or examine follow-up themes, review the project more broadly and include existing
draft and suggested tasks. Honor any narrower scope the user supplies.

A skill file does not run as a background service or guarantee automatic loading.
For ongoing activation, integrate the following instruction into the host's
consistently loaded project guidance through its authorized editing workflow:

> During app work, apply the canonical follow-up-discovery skill to relevant gaps
> encountered in the current scope. Before presenting follow-ups at a natural
> stopping point, consolidate them against existing candidates and tasks. Do not
> automatically implement them or perform a full-project audit. Explicit manual
> invocation also examines existing draft and suggested tasks for trends and groups.

Do not claim activation is installed merely because this skill was saved.

## Establish project context

Identify the project, intended users, main workflows, capabilities, explicit
requirements, intentional exclusions, and the scope currently being worked on.
Use available project context, user reports, task records, and relevant code.
Do not require a separate independent verification pass or reproducing every report
to propose a task. Preserve the distinction between reported and observed evidence.

Use the host's supported task-reading interface. Discover its actual statuses:
"draft" and "suggested" are conceptual categories, not assumed API enum values.
Retain native status names, identifiers, and links.

In ongoing mode, retrieve the existing tasks relevant to the candidate scope.
In manual mode, retrieve all accessible draft and suggested tasks for this project,
including pagination, and consult other statuses where needed to detect work
already active, completed, dismissed, or intentionally deferred.
If access or scope is incomplete, report coverage and do not claim full consolidation.
Continue with available context rather than treating missing access as an empty backlog.

## Theme lenses

Use these broad lenses as questions, not quotas or a claim of measured prevalence:

| Theme | Look for |
|---|---|
| Mistake prevention and recovery | Accidental actions, destructive defaults, invalid input, lost work, missing recovery |
| Workflow completeness | Dead ends and missing steps in actual user journeys |
| Feedback and state clarity | Ambiguous loading, saving, success, pending, and failure states |
| Discoverability and guidance | Hidden controls, unclear terminology, missing context, unhelpful empty states |
| Accessibility and interaction compatibility | Keyboard, focus, assistive technology, touch, screen-size barriers |
| Data integrity and consistency | Duplicate writes, lost updates, stale data, inconsistent rules |
| Reliability and failure recovery | Interruptions, partial failures, unsafe retries, dependency outages |
| Security and privacy | Inappropriate access, exposure, unsafe inputs, unnecessary sensitive collection |
| Performance and resource efficiency | Slow interactions, repeated work, excessive requests, unbounded resources |
| Boundary conditions and unusual usage | Empty, large, long, repeated, conflicting, and unexpected inputs |
| Diagnostics and supportability | Failures that cannot be understood, reproduced, or safely traced |
| Maintainability and recurrence prevention | Concrete fragile duplication and missing protection against known failures |

Enable conditional lenses only where relevant: authentication, payments, uploads,
AI, notifications, collaboration, offline operation, localization, and regulatory
requirements. Do not recommend adding these capabilities just to fill a category.
Frame "human error" around the conditions that make mistakes likely, not blame.

## Candidate admission

A candidate must identify:
1. A specific affected workflow, behavior, component, or requirement.
2. A meaningful consequence for users or the project.
3. Evidence with an honest basis label.
4. A bounded proposed change and observable acceptance condition.
5. Why existing implementation, tasks, or intentional exclusions do not already cover it.
6. A benefit proportionate to its disruption and likely effort.

Use these evidence labels:
- **Observed:** behavior directly seen.
- **Implementation gap:** supported by inspected implementation; not necessarily reproduced.
- **Requirement gap:** conflicts with an explicit requirement.
- **Reported:** a specific user report, with its source.
- **Preventive:** a concrete exposed condition and plausible failure mechanism.

Generic best practices and unspecified hypotheticals are not sufficient.
Existing task text is evidence that work was suggested, not proof its claim is true.
Carry its original evidence forward; do not upgrade its confidence through repetition.
Uncertainty alone does not merit an investigation task unless resolving it materially
changes a decision. Keep unsupported candidates out of the actionable proposal batch.

## Manual-mode trend and grouping pass

Analyze existing drafts and suggestions alongside newly supported candidates:

1. Normalize each into affected journey, claimed gap, consequence, proposed fix,
   evidence basis, theme, dependencies, and native task identity.
2. Identify repeated symptoms, affected journeys, shared mechanisms, and potential
   shared fixes. Distinguish repeated wording from independent reports.
3. Explain useful trends in plain language, with supporting task references.
   For example: "Four drafts concern losing work during editing."
4. Assess whether each trend is a presentation group, a duplicate set, or a candidate
   for a single implementation task. A trend is not automatically a new task.
5. Evaluate existing suggestions against admission rules. Preserve their records;
   flag unsupported or stale claims rather than silently promoting or deleting them.
6. Show existing task coverage before proposing additional tasks.

Counts describe only the retrieved scope. Task frequency is not incident frequency,
user prevalence, severity, or proof of a common root cause.
Group by user journey or failure mechanism when that explains the work better than
the theme taxonomy.

## Consolidation rules

Give each candidate one primary theme and optional secondary tags.
Compare against existing tasks and the current candidate pool before presentation.

- **Already covered:** reference the existing task; do not create a duplicate.
- **True duplicate:** propose keeping one task and retaining distinct evidence.
- **Shared fix:** propose one bounded task when it has a coherent acceptance outcome.
- **Related but separate:** group for presentation; keep independent tasks.
- **Dependency:** show ordering rather than merging dependent work indiscriminately.

Do not merge solely because titles, themes, or affected files overlap.
Keep tasks separate when ownership, acceptance, release timing, or risk differs
materially. Do not bury an urgent fix inside a large improvement initiative.
Preserve source task identities, unique requirements, evidence, dependencies,
and unresolved differences in every consolidation proposal.

Example:
- Draft A: failed save clears the form.
- Suggested B: preserve edits when a request fails.
- Suggested C: failed saves show no explanation.
- Suggested D: failed exports show no explanation.

A and B are likely duplicates. C may join them as one recoverable-save task if
the scope and acceptance fit. D shares a feedback theme but is a separate journey;
group it for visibility rather than assuming it shares the same fix.

## Presentation and handoff

At a natural stopping point, show one concise, prioritized batch:
- Coverage: mode, project scope, task records considered, and material limitations.
- Trends: meaningful patterns with evidence and source task references.
- Consolidations: source tasks, proposed grouping or merge, and the reason.
- New proposals: only admitted candidates not already adequately covered.

For each actionable proposal include title, primary theme, evidence basis/source,
consequence, bounded scope, acceptance condition, priority rationale, and related
task identities. Use plain-language priority and uncertainty, not invented scores.
For material fixes, include concrete recurrence prevention in the proposed scope
and acceptance; use the canonical Regression Guard guidance when available.

Recommend urgent data-loss, security, or core-workflow failures before convenience
improvements, based on actual exposure and consequence rather than theme alone.
Show the highest-value items first; do not silently discard remaining admitted
candidates or flood the user with a separate task for every observation.

Discovery authorizes analysis and presentation, not automatic edits to existing
tasks, archival, deletion, status transitions, execution, or code changes.
Use the existing follow-up delivery workflow for native proposals when available
and authorized; user approval and local admission still precede implementation.
If only chat delivery is possible, say the proposals have not been saved as tasks.
Do not pretend an in-memory pool persists across sessions.

Suppress unchanged proposals already shown or dismissed unless new evidence
materially changes them. Do not reopen intentionally excluded work without cause.
If nothing clears admission, report that briefly without manufacturing suggestions.

## Authorship status

This skill defines the agreed discovery and consolidation workflow. It has not
been exercised against a live project's backlog by its authoring session.
Host task access, status mapping, and activation must be established where used.
