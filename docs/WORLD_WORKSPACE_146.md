# Room atlas layout and camera (146)

The room workspace now places its five world/board navigation actions to the
left of the working surface on desktop. Narrow phones use a scrollable tab row.
The original board, roster, chat and audio nodes stay mounted. Cities and other
places have compact cards with titles, types and summaries; breadcrumbs include
an explicit parent Back action. Long descriptions are collapsible.

Map images use their real aspect ratio and a centered fit scale calculated from
both viewport dimensions. Zoom is relative to this fit; wheel zoom anchors at
the pointer. Fit resets pan and zoom. Personal views use an image-version-aware
camera format, ignoring the previous width-only camera coordinates. No camera
updates are broadcast to the room.

The map frame, including its toolbar and exit action, enters fullscreen. It has
an opaque background, fixed fullscreen bounds and no CSS transitions or animated
textures. Resize handling observes only the viewport and skips unchanged sizes;
transforms do not change layout. Navigation disconnects the observer, removes
listeners and exits fullscreen before discarding the map.

Regression tests cover initial full-image containment, fullscreen resize and
exit, unchanged-size notifications, cleanup, parent navigation, personal camera
restoration, stale requests and preservation of the existing tabletop nodes.
