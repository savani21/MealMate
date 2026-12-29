// Single-serving raw weights in grams. Times include soaking where needed.
// Keep the preparation with the recipe so similar ingredients have a clear use.
const pantryRecipes = {
  breakfast: [
    ["Toor Dal Chilla", 150, { "toor dal": 65, onion: 25 },
      "Soak the dal for two hours, grind to a batter and fold in chopped onion. Cook thin pancakes on both sides on a nonstick pan."],
    ["Carrot Rice Idli", 50, { rice: 65, carrot: 45 },
      "Grind rice to a coarse meal, simmer with grated carrot until thick, then press into idli moulds and steam until set."],
    ["Stuffed Rice Dumplings", 55, { rice: 60, "toor dal": 30, capsicum: 30 },
      "Cook the dal until tender and mash with steamed capsicum. Make a hot dough with freshly ground rice flour, enclose the filling and steam."],
    ["Vegetable Akki Roti", 35, { rice: 70, onion: 20, carrot: 30, capsicum: 25 },
      "Grind rice into flour, mix with finely chopped vegetables and hot water, pat into thin flatbreads and roast on a griddle."],
    ["Steamed Dal Dhokla", 165, { "toor dal": 65, carrot: 35 },
      "Soak dal for two hours, grind and whip the batter until airy. Fold in grated carrot, steam in a shallow tray and cut into squares."],
    ["Rice Rava Upma", 30, { rice: 65, capsicum: 35, onion: 25 },
      "Coarsely grind the rice and dry roast it. Soften diced onion and capsicum, add water and simmer the rice granules until fluffy."],
    ["Carrot Dal Cutlets", 50, { "toor dal": 55, carrot: 60, rice: 20 },
      "Cook and drain the dal, mash with steamed carrot and ground rice, shape into patties and bake until firm and browned."],
  ],
  lunch: [
    ["Dal Stuffed Capsicum", 55, { capsicum: 130, "toor dal": 60, onion: 25 },
      "Cook the dal until thick, mix with chopped onion, fill halved capsicums and bake until tender."],
    ["Carrot Kootu", 40, { carrot: 120, "toor dal": 60 },
      "Cook the dal until soft. Simmer diced carrots in the mashed dal until tender, keeping the stew thick."],
    ["Steamed Rice Noodles with Vegetables", 45, { rice: 75, capsicum: 45, carrot: 45 },
      "Make a soft hot dough from freshly milled rice flour. Press into thin noodles, steam and toss with cooked vegetable strips."],
    ["Dal Dhokli with Rice Flour", 55, { rice: 45, "toor dal": 50, onion: 25 },
      "Cook dal and onion to a simmering broth. Roll hot rice-flour dough into thin diamonds and simmer them in the dal until cooked."],
    ["Vegetable Handvo", 210, { rice: 40, "toor dal": 35, carrot: 45, onion: 20 },
      "Soak the rice and dal for three hours, grind coarsely and fold in grated vegetables. Bake in a shallow tin until the centre sets and the edges brown."],
    ["Capsicum Dal Usli", 165, { capsicum: 100, "toor dal": 65 },
      "Soak dal for two hours, grind coarsely and steam until cooked. Crumble and toss with diced capsicum in a hot pan."],
  ],
  dinner: [
    ["Roasted Capsicum and Carrot Soup", 45, { capsicum: 110, carrot: 100, onion: 30, "toor dal": 30 },
      "Roast the vegetables, cook the dal separately and blend together with hot water to make a smooth soup."],
    ["Rice Crepes with Carrot Filling", 45, { rice: 65, carrot: 80, onion: 20 },
      "Whisk ground rice flour with water, spread into thin crepes on a nonstick pan and roll around softened carrot and onion."],
    ["Steamed Dal Kofta Curry", 165, { "toor dal": 70, onion: 50, capsicum: 60, carrot: 40 },
      "Soak dal for two hours, grind coarsely, roll into balls and steam until cooked. Simmer briefly in a sauce of blended cooked vegetables."],
    ["Carrot and Onion Rice Bake", 55, { rice: 60, carrot: 75, onion: 45 },
      "Layer cooked rice with softened onions and grated carrot in a baking dish. Press down and bake until the top crisps."],
    ["Rice Flour Bhakri with Dal", 45, { rice: 55, "toor dal": 45 },
      "Simmer dal until tender. Knead freshly ground rice flour with hot water, pat into round flatbreads and dry roast on both sides. Serve with the dal."],
    ["Capsicum and Carrot Stir Fry with Rice", 30, { rice: 55, capsicum: 75, carrot: 65, onion: 30 },
      "Steam rice separately. Cook thin vegetable strips over high heat in a nonstick pan with a splash of water and serve alongside the rice."],
  ],
};

function pantryOptions(type, selected) {
  return pantryRecipes[type].flatMap(([name, minutes, weights, method]) => {
    if (!Object.keys(weights).every(key => selected.has(key))) return [];
    const amounts = selected.has("salt") ? { ...weights, salt: 1 } : weights;
    return [{
      name, prepTime: minutes + " minutes", description: method, servings: 1,
      ingredients: Object.entries(amounts).map(([key, grams]) => ({
        name: selected.get(key), quantity: grams + " g", state: "raw",
      })),
    }];
  });
}

module.exports = { pantryOptions };
