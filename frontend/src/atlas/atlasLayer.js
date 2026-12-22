// The city names of the map page's national view: a badge for each city that has published pins, on the city's own point of the real map (the same map the pins are on: same
// projection, same coordinates). A badge is a place on the real map, and pressing it zooms the real map to the city. The national view used to be a drawn country (a painted land,
// state lines and a grid): it is the street map from the first view now, so what a visitor sees at the start and what they see in a city are one map.
import L from 'leaflet';
import { layoutBadges, labelWidth } from './cities.js';

// Returns what the map page needs to drive it.
export function createAtlas(map, { onPickCity } = {}) {
  map.createPane('atlas-badges').style.zIndex = '620';
  const badgeLayer = L.layerGroup().addTo(map);
  let badges = [];
  let drawn = new Map(); // city -> { el, chip }
  const prefer = {};

  const place = () => {
    const size = map.getSize();
    const at = badges.map((b) => { const p = map.latLngToContainerPoint([b.lat, b.lng]); return { city: b.city, x: p.x, y: p.y, w: labelWidth(b.city) }; });
    for (const spot of layoutBadges(at, size, { prefer })) {
      const entry = drawn.get(spot.city);
      if (!entry) continue;
      entry.el.hidden = Boolean(spot.hidden); // (a label with nowhere to go is left off; its anchor stays)
      entry.chip.hidden = Boolean(spot.hidden);
      if (spot.hidden) continue;
      entry.el.dataset.side = spot.side;
      if (spot.dy) entry.el.dataset.lead = ''; else delete entry.el.dataset.lead;
      entry.el.style.setProperty('--dy', `${spot.dy}px`);
      entry.el.style.setProperty('--lead-top', `${Math.min(0, spot.dy)}px`);
      entry.el.style.setProperty('--lead-h', `${Math.abs(spot.dy)}px`);
    }
  };

  const setBadges = (next) => {
    badges = next;
    badgeLayer.clearLayers();
    drawn = new Map();
    for (const b of badges) {
      const el = document.createElement('div');
      el.className = 'atlas-badge';
      el.dataset.side = b.lng < 125 ? 'left' : 'right';
      const anchor = document.createElement('span');
      anchor.className = 'atlas-anchor';
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'atlas-chip';
      chip.setAttribute('aria-label', `Zoom to ${b.city}`);
      const name = document.createElement('b');
      name.textContent = b.city;
      chip.append(name); // (the city's name alone: no number, no ring)
      el.append(anchor, chip);
      chip.addEventListener('click', (event) => { event.stopPropagation(); onPickCity?.(b.city); });
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);
      L.marker([b.lat, b.lng], { pane: 'atlas-badges', keyboard: false, icon: L.divIcon({ className: 'atlas-badge-icon', html: el, iconSize: [0, 0] }) }).addTo(badgeLayer);
      drawn.set(b.city, { el, chip });
      if (b.lng < 125) prefer[b.city] = 'left';
    }
    place();
  };

  map.on('zoomend moveend resize', place);
  place();

  return {
    setBadges,
    relayout: place,
    destroy() {
      map.off('zoomend moveend resize', place);
      badgeLayer.remove();
    },
  };
}
