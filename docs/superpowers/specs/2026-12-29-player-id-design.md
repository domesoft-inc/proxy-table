# A permanent player ID

Approved 2026-12-29.

## Intent
The deck editor's Record tab counts the other players by name, so someone who renames becomes a
second person. They should stay one.

## Goals and non-goals
- A rename keeps one row under "Who you played", showing the newest name.
- Games already saved can be joined up with it.
- No accounts or passwords; the server still stores nothing.
- Match History keeps showing the name each person had in that game.

## Approaches
- **Match names:** cannot see a rename.
- **Accounts on a server:** there is no permanent host.
- **A random ID in each profile (chosen):** travels with the profile and its backups. A blank
  profile is a new person.

## Design
- The profile gets a random `id`, made the first time it is needed and never shown. Restoring a
  backup made before there were ids keeps the current one.
- `join` and `create` carry it; the server keeps it on the seat for the room's life and puts it in
  the finished game's table. Anyone at that table can read it, which is accepted.
- Older games have no ids. One under a name that later appears with exactly one id is counted as
  that player.
- **Same person as…** on a row merges two rows, and **Separate** undoes it. Merges are saved in the
  viewer's own profile only.
- With anyone on an app without this, their games go by name as before.
