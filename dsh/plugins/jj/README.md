# Jujutsu checkout for DSH

In **Plugins → Add plugin**, enter this package directory's absolute path. No build is needed. This bundle targets DSH Web `0.2.3-alpha.4` and requires `jj` on the DSH Host's PATH.

The **New Session** options and **Environment** row both show the Jujutsu bookmark (or change ID if no bookmark is reachable) and Starship-style markers such as `main ◌+9 !2`. `◌` means the change has no description; `+` and `!` count added and modified files. The karate icon is inline SVG, so it displays even without a Nerd Font. The label updates on directory changes and refreshes about every ten seconds while visible.

The probe uses a confined, read-only `jj log --ignore-working-copy`: it doesn't snapshot edits, import Git refs, or fall back to unconfined execution. In a colocated repo, it also counts unsnapshotted files when the Git index is clean and Git HEAD matches the sole parent of `@`; otherwise counts come from the last Jujutsu snapshot. Plain Git checkouts, remote tool environments, and unsuccessful probes retain the original Forge controls. In Jujutsu workspaces the New Session badge replaces the Git worktree toggle; this plugin doesn't create `jj` workspaces or change the Changes tab or change-request handling.
