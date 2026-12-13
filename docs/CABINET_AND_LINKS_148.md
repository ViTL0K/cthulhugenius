# Cabinet, place navigation and visual map links (148)

- The room World map view always renders the world root, without country/city
  lists. The separate directory groups countries and provides horizontal city
  tabs, city maps, location cards, images and parent navigation. The selected
  directory place and personal map cameras survive switching views.
- Existing atlas objects now render over their map and open their authorized
  target place. The server continues to filter objects, names, targets and files.
- Every owner map card has Edit transitions. A click creates a draft point;
  choosing Open → Place binds the existing place ID. Dragging updates normalized
  coordinates locally; explicit Save uses existing object revision checks.
  Existing polygon/polyline objects can also be selected and moved. Map images,
  source versions and visibility rules remain separate and unchanged.
- World library, maps/routes and maintenance tools can mount in the right-hand
  owner editor pane. Switching sections disposes them while retaining the tree.
- The account cabinet has Games, Heroes, Worlds and Archive tabs. Game summaries
  are clamped to two lines; owner maintenance actions are in the overflow menu.
  Quick entry continues to fetch and verify the server's active game list.
- Personal hero identity is independent of a game. The additive migration adds
  personal_heroes and personal_hero_games. Existing personal sheets are adopted
  once, by stable source record ID, when their owner opens hero management. The
  existing full character-sheet editor is reused for free heroes. Assigned
  prepared heroes retain their existing ownership and visibility checks.
- Room sheets remain the existing game runtime format. Selecting another hero
  ends the previous participation link without removing history. Editing an
  active linked room sheet updates the personal hero; editing a free hero updates
  its current nonarchived room sheets. Archived games retain their sheet data.
  Hero archive/restore is owner-only and independent of game archive/restore.
  Personal saves and archive actions check revisions; save propagation uses a
  per-write token inside the same D1 transaction.
- No existing tables or files are cleared. Archiving a game uses its existing
  global lifecycle row and keeps all memberships, materials and hidden access.

Validation includes archive visibility for multiple members, owner isolation,
stale personal saves, retained game snapshots, repeatable migration, late UI
responses, place grouping, map-object dragging/saving and all world sidebar
sections. Automated fixtures use disposable local SQLite data.
