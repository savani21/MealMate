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
  [/onion paratha/, "Knead wheat flour with water and rest the dough. Fill with finely chopped onion, seal and roll gently. Roast both sides on a hot griddle."],
  [/aloo paratha|^aloo roti$/, "Boil and mash the potato. Knead flour with water, enclose the filling and roll gently. Roast on both sides until golden."],
  [/uttapam/, "Soak rice until soft and grind with water into a thick batter. Spread a thick round on a hot nonstick pan and press the chopped topping into it. Cook both sides until set."],
  [/rice dosa/, "Soak rice until soft and grind with water into a smooth, thin batter. Spread thinly on a hot griddle. Cook until crisp at the edges and lift gently."],
  [/aloo tikki/, "Boil potatoes until soft and drain. Mash, form flat patties and pan roast until crisp on both sides."],
  [/^poha$/, "Rinse the flattened rice briefly and drain until soft. Toss gently in a warm pan with the listed seasonings and steam covered for three minutes."],
  [/upma|vegetable dalia/, "Dry roast the grain until fragrant. Add hot water gradually while stirring and simmer with any listed vegetables until tender."],
  [/besan chilla/, "Whisk gram flour with water into a pourable batter. Spread thinly on a hot pan and cook both sides until golden."],
  [/moong dal chilla/, "Soak moong dal for three hours and drain. Grind with a little water into batter and cook thin rounds on both sides until golden."],
  [/thepla/, "Mix chopped fenugreek with wheat flour and knead with water. Roll into thin discs and roast both sides until brown spots appear."],
  [/paneer sandwich/, "Crumble the paneer and spread it between bread slices. Toast on both sides until the filling is hot and the bread is golden."],
  [/vegetable sandwich/, "Prepare the listed vegetables, boiling any potato until soft before slicing. Layer between bread slices and toast until golden."],
  [/noodles|pasta/, "Boil the pasta or noodles until tender and drain. Stir-fry the chopped vegetables until just tender and toss together over medium heat."],
  [/chicken pulao/, "Brown diced chicken in a deep pot. Add rinsed rice and water, cover and simmer until the rice is tender and chicken reaches 74°C throughout."],
  [/egg fried rice/, "Cook the rice and spread it out to release steam. Scramble the egg until set, add the rice and stir-fry until hot."],
  [/paneer rice bowl/, "Steam the rinsed rice until fluffy. Sear cubed paneer on both sides and serve over the rice."],
  [/roti with aloo/, "Knead flour with water, roll into discs and roast on both sides. Boil potatoes until tender, then peel and cube. Sauté the potatoes and serve with the rotis."],
  [/paneer bhurji with roti/, "Knead flour with water, roll into discs and roast on both sides. Crumble the paneer and sauté briefly until hot. Serve with the rotis."],
  [/chana masala with roti/, "Soak chickpeas overnight and boil in fresh water until soft. Mash a few and simmer with the cooking liquid until thick. Knead flour with water, roll into discs and roast on both sides to serve with the chickpeas."],
  [/aloo tamatar|sabzi/, "Chop the vegetables into small even pieces. Simmer covered with a little water until fork tender. Uncover and cook off excess moisture."],
  [/paneer masala/, "Chop the tomato and simmer until soft. Mash into a thick sauce, stir in cubed paneer and heat through."],
  [/paneer bhurji/, "Soften the chopped vegetables in a hot skillet. Crumble the paneer into the pan and stir gently until hot."],
  [/dal rice|jeera rice with dal/, "Simmer rinsed dal in water until soft and mash lightly. Steam the rice separately, tossing with toasted cumin if listed. Serve the dal over the rice."],
  [/rajma chawal|chole chawal/, "Soak the beans overnight, drain and rinse. Boil vigorously in fresh water for at least 30 minutes, then simmer until fully tender. Mash a few to thicken the gravy and serve over steamed rice."],
  [/khichdi/, "Rinse rice and dal together. Add four parts water to one part grain mix and simmer with any listed vegetables until soft and creamy."],
  [/kadhi chawal/, "Whisk curd, gram flour and water until smooth. Bring to a gentle boil while stirring and simmer until thickened and cooked through. Serve over steamed rice."],
  [/chicken curry/, "Cook the chopped vegetables into a thick sauce with a splash of water. Add chicken pieces and simmer until they reach 74°C throughout."],
  [/egg curry/, "Hard-boil the eggs and peel them. Cook the chopped vegetables into a thick sauce with a splash of water. Halve the eggs and simmer briefly in the sauce."],
  [/tomato soup/, "Simmer chopped tomatoes in water until very soft. Cool slightly, blend until smooth and reheat before serving."],
  [/rice porridge/, "Rinse the rice and add six parts water. Simmer gently, stirring regularly until the grains break down and thicken the porridge."],
  [/curd rice/, "Cook rice until soft and mash lightly. Allow to cool briefly and fold in whisked curd just before serving."],
  [/pulao/, "Soften the chopped vegetables in a deep pan. Stir in rinsed rice and add twice its volume of water. Cover and simmer until tender, rest five minutes and fluff."],
  [/rice$/, "Steam rinsed rice until tender. Sauté any listed vegetables until cooked through and toast any cumin briefly. Toss with the rice in a hot pan and serve."],
];

function localInstructions(option) {
  const key = dishKey(option.name);
  const method = option.description.endsWith(" prepared with your selected ingredients.")
    ? methods.find(([pattern]) => pattern.test(key))?.[1]
    : option.description;
  if (!method) return [];
  const instructions = method.split(/(?<=\.)\s+/);
  if (option.ingredients.some(item => /^(salt|turmeric|green chili|oil)$/i.test(item.name))) {
    instructions.push("Use the listed oil and seasonings during cooking, adjusting salt to taste.");
  }
  return instructions;
}

function validInstructions(steps) {
  return Array.isArray(steps) && steps.length > 0 && steps.length <= 16 &&
    steps.every(step => typeof step === "string" && step.trim().length >= 4 && step.length <= 800);
}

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
    const instructions = localInstructions(option);
    if (!instructions.length) break;
    return { ...option, name: mealName.trim(), category: slot, diet, instructions,
      ingredients: option.ingredients.map(item => item.quantity + " " + item.name) };
  }
  const exact = buildCuratedFallback({ ingredients, diet, category, mealName });
  if (!exact || dishKey(exact.name) !== key || DIET_FORBIDDEN[preference]?.test(exact.ingredients.join(" "))) return null;
  return { ...exact, name: mealName.trim(), category, diet: preference === "any" ? exact.diet : diet };
}

module.exports = { plannedRecipe, dishKey, localInstructions, validInstructions };
