# Who reads what — audiences and the public/private rule

This repository is public. Research assistants, collaborators, funders,
and strangers can read every tracked file. Only JB commits. These two
facts set the policy:

## The rule

- **Public (tracked in git)**: everything written FOR a named audience —
  RA instructions, reviewer instructions, collaborator instructions,
  governance, engineering docs, data manifests. Write each document so
  its audience can act on it without asking; explicit beats implied,
  because JB works from multiple machines and cannot be the memory.
- **Private (never in git)**: personal contact details (email addresses,
  phone numbers), credentials and API keys, RA assignment tracking that
  names individuals' progress, unredacted operations notes, and
  anything a collaborator sent that they did not agree to publish.
  Private material lives in `.private/` (git-ignored), synced by the
  private-sync mechanism (`.private-sync.env`, whose bucket name stays
  out of git), and in the project's private records.
  Named credit in manifests and the changelog is public by design and
  is granted per JB's attribution rule — credit yes, contact details no.
- **Private infrastructure and process (never in git, commit messages,
  branch names or pull requests)**: machine and host names, network
  addresses, absolute local paths (`/Users/<name>/`, `/home/<name>/`,
  `~/`), private repository names and paths, private bucket names,
  account identifiers, agent instructions, agent branch names, handover
  notes, execution logs, and internal deliberation (review memos, model
  panels, process narrative and informal remarks). Public documents record
  the decision and its public reasons; where they need to point at private
  material they say "the project's private records" without naming it.
  `node scripts/check_public_boundary.mjs` checks tracked files, and CI
  runs it on every pull request with the commit messages and branch name.

## Audience directories

- `docs/people/jb/` — JB, project lead, maintainer, and reviewer.
- `docs/people/ra/` — research assistants (public; RAs work from these
  pages directly).
- `docs/people/jw/` — JW, co-investigator and reviewer.
- `docs/people/guy/` — Guy Lavender Forsyth, Vanuatu census
  collaborator.
- `docs/people/rw/` — Robert Woodberry, historical mission-station
  data collaborator and reviewer.
- Engineering and agents: `docs/development/`, `docs/playbooks/`,
  `AGENTS.md` (public, generic contribution rules only).
- `docs/people/research-tier-onboarding.md` — how team members join the
  private research tier; membership is JB's grant.

Each directory's README is the entry point; deeper documents live
alongside. When instructions change, change the document — do not rely
on email threads; the repo is the durable copy (email is where
documents get lost).
