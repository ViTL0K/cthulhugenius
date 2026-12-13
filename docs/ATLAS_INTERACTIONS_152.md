# Atlas contours and hover previews (152)

The existing atlas maps, object IDs, target place IDs and permissions are reused.
No countries, cities or locations are recreated. Existing country point links
remain small compatibility points until their owner draws an accurate contour;
the application does not infer borders from raster images or invent geometry.

Owner workflow:

1. Open a map card → Edit transitions → Outline country. Click along its border,
   then Close contour. Choose the existing country under Open and Save transition.
   Selecting an existing country point before outlining preserves its object ID
   and destination. Outline editing supports moving vertices, inserting the
   nearest-edge vertex, removing vertices, undo and discarding unsaved changes.
2. On a country/city map, Place point and select the child city/location. Object
   positions are normalized to the image. A completed drag is still local until
   explicit Save. The editor fetches only target places at the map's current level.
3. In the existing place editor use Preview photo to upload or select an image.
   This is independent of the map and gallery. The browser creates a proportional
   thumbnail up to 480×320, 128 KiB; source selection is limited to 8 MiB / 16 MP.
   The Worker performs no expensive image conversion.

The reader renders transparent SVG country regions and small fixed-size points
with 44 CSS-pixel hit areas. Levels are filtered using authorized target metadata:
world → country/region; country/region → child cities; city → child locations.
Raster maps and geometry share the same camera, while hit targets stay in screen
coordinates. Panning can start inside a country region without activating it.

One preview card appears after 400ms, or after a first touch. Keyboard focus shows
it; Enter opens the place, Escape closes it. Moving into the card gets a short
hide grace period. Panning, zooming, resizing, fullscreen changes and navigation
cancel the preview and its pending request. The card is clamped inside the map
viewport/top layer. Missing/broken photos leave only the title and Open action.
Opening a mapless place retains the existing description/material view and never
moves a hero or starts travel.

`0152_world_previews.sql` adds a place-to-thumbnail relation with existing asset
IDs. Place saves use the existing revision/write-token transaction. The preview
API requires a matching map/object/place context and checks object and inherited
place permissions. Photos require both name and description access. Binary URLs
are checked independently; private thumbnail bytes use conditional ETags with
server authorization before 304. No metadata request runs on pointer movement;
requests start only after a hover/focus/touch selection, and stale replies cannot
replace a later card. No authorization-sensitive metadata is persisted client-side.

World export format 3 includes thumbnail resources and relations. Imports retain
support for formats 1 and 2. Existing source files, map histories and links remain.
Automated checks use disposable SQLite fixtures including Morvegia → Oso → a
library; no production map/place records are added or replaced by those checks.
