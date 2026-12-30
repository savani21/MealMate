const { buildLocalOptions } = require("./localFallbackService");
const { buildCuratedFallback } = require("../../utils/curatedFallbackRecipes");
const { DIET_FORBIDDEN } = require("./validationService");

// Dish names must retain words that ingredient normalization removes (e.g. "roasted").
const dishKey = value => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");

const methods = [
  [/^egg bhurji$/, "Soften the chopped vegetables in a skillet. Add beaten eggs and stir gently until fully set."],
  [/^masala oats$/, "Simmer chopped vegetables in water until tender. Stir in the oats and cook until creamy."],
  [/^banana oat pancakes$/, "Grind the oats and mash the banana. Combine with a splash of water and cook small pancakes on both sides until set."],
  [/^banana milkshake$/, "Peel and slice the banana. Blend with cold milk until smooth and serve immediately."],
  [/paratha|^aloo roti$/, "Knead wheat flour with water and rest the dough. Fill with finely chopped onion or mashed boiled potato as listed. Seal, roll gently and roast both sides on a hot griddle."],
  [/uttapam|rice dosa/, "Soak the rice until soft and grind with water to a smooth batter. Spread on a hot nonstick griddle, thinly for dosa or thickly with chopped toppings for uttapam. Cook both sides until set and golden."],
  [/aloo tikki/, "Boil potatoes until soft and drain. Mash, form flat patties and pan roast until crisp on both sides."],
  [/^poha$/, "Rinse the flattened rice briefly and drain until soft. Toss gently in a warm pan with the listed seasonings and steam covered for three minutes."],
  [/upma|vegetable dalia/, "Dry roast the grain until fragrant. Add hot water gradually while stirring and simmer with any listed vegetables until tender."],
  [/besan chilla/, "Whisk gram flour with water into a pourable batter. Spread thinly on a hot pan and cook both sides until golden."],
  [/moong dal chilla/, "Soak moong dal for three hours and drain. Grind with a little water into batter and cook thin rounds on both sides until golden."],
  [/thepla/, "Mix chopped fenugreek with wheat flour and knead with water. Roll into thin discs and roast both sides until brown spots appear."],
  [/sandwich/, "Prepare the filling by crumbling paneer or slicing the listed vegetables, boiling any potato first. Layer between bread slices and toast until golden."],
  [/noodles|pasta/, "Boil the pasta or noodles until tender and drain. Stir-fry the chopped vegetables until just tender and toss together over medium heat."],
  [/chicken pulao/, "Brown diced chicken in a deep pot. Add rinsed rice and water, cover and simmer until the rice is tender and chicken reaches 74°C throughout."],
  [/egg fried rice/, "Cook the rice and spread it out to release steam. Scramble the egg until set, add the rice and stir-fry until hot."],
  [/paneer rice bowl/, "Steam the rinsed rice until fluffy. Sear cubed paneer on both sides and serve over the rice."],
  [/roti with aloo|paneer bhurji with roti|chana masala with roti/, "Knead flour with water, roll into discs and roast on both sides. For the side, use the listed filling of boiled potato, crumbled paneer or fully cooked chickpeas. Sauté with the listed seasonings and serve with the rotis."],
  [/aloo tamatar|sabzi|paneer masala|paneer bhurji/, "Chop the vegetables and simmer with a little water until soft. Cook any diced potatoes until fork tender. For paneer, crumble for bhurji or cube for masala and stir in until heated through."],
  [/dal rice|jeera rice with dal/, "Simmer rinsed dal in water until soft and mash lightly. Steam the rice separately, tossing with toasted cumin if listed. Serve the dal over the rice."],
  [/rajma chawal|chole chawal/, "Soak the beans overnight, drain and rinse. Boil vigorously in fresh water for at least 30 minutes, then simmer until fully tender. Mash a few to thicken the gravy and serve over steamed rice."],
  [/khichdi/, "Rinse rice and dal together. Add four parts water to one part grain mix and simmer with any listed vegetables until soft and creamy."],
  [/kadhi chawal/, "Whisk curd, gram flour and water until smooth. Bring to a gentle boil while stirring and simmer until thickened and cooked through. Serve over steamed rice."],
  [/chicken curry|egg curry/, "Cook the chopped vegetables into a thick sauce with a splash of water. For chicken, simmer the pieces in the sauce until they reach 74°C throughout. For eggs, hard-boil, peel and simmer briefly in the sauce."],
  [/tomato soup/, "Simmer chopped tomatoes in water until very soft. Cool slightly, blend until smooth and reheat before serving."],
  [/rice porridge/, "Rinse the rice and add six parts water. Simmer gently, stirring regularly until the grains break down and thicken the porridge."],
  [/curd rice/, "Cook rice until soft and mash lightly. Allow to cool briefly and fold in whisked curd just before serving."],
  [/pulao/, "Soften the chopped vegetables in a deep pan. Stir in rinsed rice and add twice its volume of water. Cover and simmer until tender, rest five minutes and fluff."],
  [/rice$/, "Steam rinsed rice until tender. Sauté any listed vegetables until cooked through and toast any cumin briefly. Toss with the rice in a hot pan and serve."],
];

function plannedRecipe({ mealName, ingredients, category, diet }) {
  const key = dishKey(mealName);
  if (!key) return null;
  const preference = dishKey(diet);
  const pool = ingredients.split(",").map(item => item.trim()).filter(Boolean);
  const types = ["breakfast", "lunch", "dinner"];
  const type = dishKey(category);
  for (const slot of types.includes(type) ? [type] : types) {
    const option = buildLocalOptions(pool, slot, preference).find(item => dishKey(item.name) === key);
    if (!option) continue;
    const method = option.description.endsWith(" prepared with your selected ingredients.")
      ? methods.find(([pattern]) => pattern.test(key))?.[1]
      : option.description;
    if (!method) break;
    const instructions = method.split(/(?<=\.)\s+/);
    if (option.ingredients.some(item => /^(salt|turmeric|green chili|oil)$/i.test(item.name))) {
      instructions.push("Use the listed oil and seasonings during cooking, adjusting salt to taste.");
    }
    return { ...option, name: mealName.trim(), category: slot, diet, instructions,
      ingredients: option.ingredients.map(item => item.quantity + " " + item.name) };
  }
  const exact = buildCuratedFallback({ ingredients, diet, category, mealName });
  if (!exact || dishKey(exact.name) !== key || DIET_FORBIDDEN[preference]?.test(exact.ingredients.join(" "))) return null;
  return { ...exact, name: mealName.trim(), category, diet: preference === "any" ? exact.diet : diet };
}

module.exports = { plannedRecipe, dishKey };
