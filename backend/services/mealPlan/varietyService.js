// Treat spelling, punctuation and common aliases as the same dish.
function dishKey(option) {
  const name = option.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const aliases = {
    "onion rice": "onion pulao",
    "vegetable rice": "vegetable pulao",
    "aloo pulao": "potato rice",
    "tomato pulao": "tomato rice",
  };
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}

function distributeChoices(days, menus) {
  const slots = [];
  for (const day of days) {
    for (const [type, choices] of Object.entries(menus)) {
      for (let i = 0; i < 3; i++) slots.push({ day, type, choices });
    }
  }

  // Match dishes to slots across the entire preview. If a later category
  // needs a shared dish, move its earlier owner to another available choice.
  const owners = new Map();
  function assign(slot, visited) {
    const free = slot.choices.find(o => !owners.has(dishKey(o)));
    if (free) {
      owners.set(dishKey(free), slot);
      slot.option = free;
      return true;
    }
    for (const option of slot.choices) {
      const key = dishKey(option);
      if (visited.has(key)) continue;
      visited.add(key);
      if (assign(owners.get(key), visited)) {
        owners.set(key, slot);
        slot.option = option;
        return true;
      }
    }
    return false;
  }
  for (const slot of slots) assign(slot, new Set());

  // Only repeat when a full matching is impossible. Reserve other meals'
  // choices for the day, then prefer the least used and least recent dish.
  const counts = new Map();
  const lastDay = new Map();
  const defaults = new Map();
  for (const slot of slots) {
    const { day, type, choices } = slot;
    const options = day[type + "Options"] ??= [];
    if (!slot.option) {
      const reserved = new Set(slots.filter(s => s.day === day && s.option)
        .map(s => dishKey(s.option)));
      const rank = o => {
        const key = dishKey(o);
        return (reserved.has(key) ? 1000 : 0) +
          (counts.get(key) || 0) * 100 + (lastDay.get(key) || 0) * 10 +
          (options.length === 0 ? defaults.get(key) || 0 : 0);
      };
      slot.option = choices.filter(o => !options.some(other => dishKey(o) === dishKey(other)))
        .sort((a, b) => rank(a) - rank(b))[0];
    }
    const key = dishKey(slot.option);
    counts.set(key, (counts.get(key) || 0) + 1);
    lastDay.set(key, day.day);
    if (!options.length) defaults.set(key, (defaults.get(key) || 0) + 1);
    options.push(slot.option);
    day[type] = options[0].name;
  }
}

module.exports = { dishKey, distributeChoices };
