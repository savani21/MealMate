const { pantryOptions } = require("./pantryRecipes");
const { normalizeIngredientName } = require("../../utils/ingredientMatcher");
const { DIET_FORBIDDEN } = require("./validationService");

// Per-serving estimates for the selected ingredients, in grams.
function portion(name) {
  if (/^(salt|turmeric|cumin|jeera|green chili|pepper)/.test(name)) return 1;
  if (/^(oil|ghee|ginger|garlic|coriander)/.test(name)) return 5;
  if (/^(onion|pea|carrot|capsicum)/.test(name)) return 40;
  if (/^(egg|paneer|potato|chicken|curd|yogurt|tofu|banana|apple)/.test(name)) return 100;
  if (name === "milk") return 180;
  return 65;
}

function buildLocalOptions(pool, type, diet) {
  // Each recipe has defining ingredient groups. A recipe is offered only
  // when every defining group is present in the user's allowed ingredient pool.
  // Additional ingredients are included only when the user selected them.
  const recipes = {
    breakfast: [
      { name: "Egg Bhurji", required: [["egg"], ["onion", "tomato"]] },
      { name: "Masala Oats", required: [["oats"], ["onion", "tomato", "carrot", "peas"]] },
      { name: "Banana Oat Pancakes", required: [["banana"], ["oats"]] },
      { name: "Banana Milkshake", required: [["banana"], ["milk"]] },
      { name: "Onion Paratha", required: [["wheat flour"], ["onion"]] },
      { name: "Onion Uttapam", required: [["rice"], ["onion"]] },
      { name: "Rice Dosa", required: [["rice"]] },
      { name: "Aloo Tikki", required: [["potato"]] },
      { name: "Tomato Uttapam", required: [["rice"], ["tomato"]] },
      { name: "Poha", required: [["poha", "flattened rice"]] },
      { name: "Vegetable Upma", required: [["rava", "sooji", "semolina"]] },
      { name: "Besan Chilla", required: [["besan", "gram flour"]] },
      { name: "Aloo Paratha", required: [["wheat", "wheat flour", "atta"], ["potato", "aloo"]] },
      { name: "Paneer Bhurji", required: [["paneer"], ["onion", "tomato"]] },
      { name: "Paneer Sandwich", required: [["paneer"], ["bread"]] },
      { name: "Vegetable Sandwich", required: [["bread"], ["potato", "carrot", "cucumber", "tomato"]] },
      { name: "Dalia Upma", required: [["dalia", "broken wheat"]] },
      { name: "Moong Dal Chilla", required: [["moong dal", "mung dal"]] },
      { name: "Thepla", required: [["wheat", "wheat flour", "atta"], ["methi", "fenugreek"]] },
      { name: "Masala Vegetable Noodles", required: [["noodles"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
      { name: "Indian Vegetable Pasta", required: [["pasta"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
      { name: "Vegetable Rice", required: [["rice"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
    ],
    lunch: [
      { name: "Chicken Pulao", required: [["chicken"], ["rice"]] },
      { name: "Egg Fried Rice", required: [["egg"], ["rice"]] },
      { name: "Paneer Rice Bowl", required: [["paneer"], ["rice"]] },
      { name: "Aloo Tamatar", required: [["potato"], ["tomato"]] },
      { name: "Onion Pulao", required: [["rice"], ["onion"]] },
      { name: "Potato Rice", required: [["rice"], ["potato"]] },
      { name: "Tomato Onion Sabzi", required: [["tomato"], ["onion"]] },
      { name: "Dal Rice", required: [["rice"], ["dal", "lentil"]] },
      { name: "Vegetable Pulao", required: [["rice"], ["vegetable", "mixed vegetables", "carrot", "peas", "beans"]] },
      { name: "Rajma Chawal", required: [["rajma", "kidney bean"], ["rice"]] },
      { name: "Chole Chawal", required: [["chana", "chickpea"], ["rice"]] },
      { name: "Vegetable Khichdi", required: [["rice"], ["dal", "lentil"], ["carrot", "peas", "potato"]] },
      { name: "Tomato Rice", required: [["rice"], ["tomato"]] },
      { name: "Jeera Rice", required: [["rice"], ["cumin", "jeera"]] },
      { name: "Paneer Masala", required: [["paneer"], ["tomato"]] },
      { name: "Aloo Roti", required: [["potato", "aloo"], ["wheat", "wheat flour", "atta"]] },
      { name: "Kadhi Chawal", required: [["curd", "yogurt"], ["besan", "gram flour"], ["rice"]] },
      { name: "Masala Vegetable Noodles", required: [["noodles"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
      { name: "Indian Vegetable Pasta", required: [["pasta"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
      { name: "Vegetable Fried Rice", required: [["rice"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
    ],
    dinner: [
      { name: "Chicken Curry", required: [["chicken"], ["tomato", "onion"]] },
      { name: "Egg Curry", required: [["egg"], ["tomato", "onion"]] },
      { name: "Paneer Bhurji", required: [["paneer"], ["onion", "tomato"]] },
      { name: "Aloo Pulao", required: [["rice"], ["potato"]] },
      { name: "Onion Rice", required: [["rice"], ["onion"]] },
      { name: "Tomato Soup", required: [["tomato"]] },
      { name: "Aloo Pyaz Sabzi", required: [["potato"], ["onion"]] },
      { name: "Rice Porridge", required: [["rice"]] },
      { name: "Dal Khichdi", required: [["rice"], ["dal", "lentil"]] },
      { name: "Roti with Aloo Sabzi", required: [["wheat", "wheat flour", "atta"], ["potato", "aloo"]] },
      { name: "Paneer Bhurji with Roti", required: [["paneer"], ["wheat", "wheat flour", "atta"]] },
      { name: "Tomato Pulao", required: [["rice"], ["tomato"]] },
      { name: "Vegetable Dalia", required: [["dalia", "broken wheat"], ["vegetable", "mixed vegetables", "carrot", "peas"]] },
      { name: "Curd Rice", required: [["rice"], ["curd", "yogurt"]] },
      { name: "Moong Dal Khichdi", required: [["rice"], ["moong dal", "mung dal"]] },
      { name: "Chana Masala with Roti", required: [["chana", "chickpea"], ["wheat", "wheat flour", "atta"]] },
      { name: "Vegetable Pulao", required: [["rice"], ["vegetable", "mixed vegetables", "carrot", "peas", "beans"]] },
      { name: "Jeera Rice with Dal", required: [["rice"], ["cumin", "jeera"], ["dal", "lentil"]] },
      { name: "Masala Vegetable Noodles", required: [["noodles"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
      { name: "Indian Vegetable Pasta", required: [["pasta"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
      { name: "Vegetable Fried Rice", required: [["rice"], ["vegetable", "mixed vegetables", "carrot", "peas", "capsicum"]] },
      { name: "Capsicum Rice", required: [["rice"], ["capsicum"]] },
    ],
  };


  const selected = new Map();
  for (const item of pool) {
    const key = normalizeIngredientName(item);
    if (key && !selected.has(key)) selected.set(key, item);
  }
  // Match whole ingredients. For example, chickpeas cannot substitute for peas.
  const match = (aliases) => [...selected.keys()].find((key) =>
    aliases.some((alias) => key === normalizeIngredientName(alias) ||
      (alias === "dal" && key.endsWith(" dal")))
  );
  const options = pantryOptions(type, selected);
  for (const recipe of recipes[type]) {
    const required = recipe.required.map(match);
    if (required.includes(undefined) || DIET_FORBIDDEN[diet]?.test(recipe.name)) continue;
    const sweet = required.includes("banana");
    const extras = sweet ? [] : ["salt", "oil", "cumin", "green chili", "turmeric"];
    const ingredients = [...new Set([...required, ...extras.filter(key => selected.has(key))])]
      .map(key => ({ name: selected.get(key), quantity: portion(key) + " g", state: "raw" }));
    options.push({
      name: recipe.name,
      description: recipe.name + " prepared with your selected ingredients.",
      prepTime: /milkshake|soup/i.test(recipe.name) ? "15 minutes" : "25 minutes",
      servings: 1,
      ingredients,
    });
  }
  return options;
}

module.exports = { buildLocalOptions };
