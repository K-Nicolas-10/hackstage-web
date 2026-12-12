# 0003: Festival map as an image with a metre scale

Status: accepted, 2026-12-12

## Context

The organizers will provide a festival map, probably a stylised image, not a georeferenced one. Positioning works in metres. We have no GPS data.

## Decision

- Store one map image per site. An admin sets the scale by picking two points and entering the real distance.
- Store all coordinates in metres from the image top-left, with y pointing down. The frontend converts metres to pixels with `metres_per_px`.
- The SPA renders the map as SVG layers: image, zones, gateways, bracelets.

## Alternatives

- **Lat/lon with MapLibre and an image overlay:** needs georeferencing and a tile source, and gives us nothing without GPS.
- **Pixel coordinates:** break when the map image is replaced at another resolution.

## Consequences

- A new map image at a different resolution keeps all positions, as long as the scale is set again.
- A stylised map that is not to scale distorts positions. Setup warns the admin to check scale between more than one pair of points.
