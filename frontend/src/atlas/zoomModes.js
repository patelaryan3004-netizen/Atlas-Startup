// Where the map page's views change, in map zoom, and where the national view looks. Kept apart from the drawing (atlasLayer.js, geo.js: the coastline is a
// file of its own) so the map can ask them without carrying the country's outline until the drawing is wanted.
//
// The map page opens on the real street map, the same one the cities are on, with the names of the cities over it. Below ATLAS_ZOOM the view is the national one (its heading says
// "National overview"); the whole map is drawn whole zoom levels from TILES_LOAD_ZOOM. The city names stay over the street map until the pins come in (PINS_ZOOM, a city's own
// scale): there are no clusters, no counts and no rings between the two, so what is in between is the street map and the names of the cities, and then a company's own logo.
export const ATLAS_ZOOM = 6.5;
export const PINS_ZOOM = 8;
// A company's pin is brought into view at least this close (a street map's neighbourhood), so its logo stands on its own.
export const PIN_FOCUS_ZOOM = 12;
export const TILES_LOAD_ZOOM = 5.5;
export const SMALL_ZOOM = 3.7; // under this (a phone's country) the state names are left off

// All of the mainland and Tasmania: the west coast to the east coast, Cape York to the south of Tasmania.
export const NATIONAL_BOUNDS = [[-44.2, 112.4], [-9.8, 154.6]];

// The room the national view leaves round the country: a little on a wide screen; on a phone, the sheet at the bottom takes the lower part.
export function nationalPadding(narrow) {
  return narrow ? { paddingTopLeft: [8, 8], paddingBottomRight: [8, 96] } : { paddingTopLeft: [28, 28], paddingBottomRight: [28, 28] };
}

// The room a city's pins are fitted into.
export function cityPadding(narrow) {
  return narrow ? { paddingTopLeft: [32, 48], paddingBottomRight: [32, 150] } : { paddingTopLeft: [64, 64], paddingBottomRight: [64, 96] };
}
export const CITY_FIT_MAX_ZOOM = 13;
