# Guided world editor (145)

The owner editor keeps a lazy, paginated world tree beside the selected place.
Selecting a name opens its details, map, images and children; Back restores the
previous editor view. On narrow screens the tree moves above the content.

Creation follows the current parent: country at the root, city inside a country,
location inside a city. The short form contains name, location kind, summary and
primary media. Other fields and explicit parent overrides remain in Advanced.
New places default to hidden. Save opens the created place; Save and add another
keeps its parent and kind for the next entry.

Maps can be uploaded and bound directly from a world/place card. Replacement
preserves immutable versions and marks existing geometry for review. Removing a
map detaches its current image without deleting history. Photo replacement or
removal changes attachment links without deleting the source file. Timestamps
use stored creation/update times, rendered in the user's local timezone.

`0145_world_editor.sql` adds only `world_place_details`, keyed by the existing
place ID. It is safe to repeat. Location kind and attachment updates share the
existing revision-checked save. Exports now use format version 2, including place
details; version 1 imports remain supported. Existing worlds, adventures, scenes,
materials, files and permission rules are retained.

Validation: 275 automated tests passed, including guided creation/navigation,
save-and-continue, map binding/version preservation, photo replacement/unlinking,
private file access, stale revisions, backup round-trip and repeatable migration.
Authenticated production CRUD and visual browser layout were not tested.
