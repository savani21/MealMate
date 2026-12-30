const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const MealPlan = require("../models/MealPlan");
const Pantry = require("../models/user/PantryItem");
const Grocery = require("../models/user/GroceryList");
const Recipe = require("../models/user/Recipe");
const { createMealPlan } = require("../controllers/mealPlanController");

const ingredients = "rice, onion, potato, tomato, wheat flour, paneer, moong dal, poha, carrot, peas";
const types = ["breakfast", "lunch", "dinner"];
const env = { ...process.env };
beforeEach(t => {
  delete process.env.OPENROUTER_API_KEY;
  t.mock.method(Pantry, "find", () => ({ select() { return this; }, lean: async () => [] }));
});
afterEach(() => {
  for (const key of ["OPENROUTER_API_KEY", "OPENROUTER_TIMEOUT_MS"]) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
});

async function request(overrides = {}) {
  const body = { diet: "vegetarian", goal: "healthy-eating", duration: 1,
    availableIngredients: ingredients, ingredientMode: "available", previewOnly: true, ...overrides };
  const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
  await createMealPlan({ user: { id: "demo" }, body }, res);
  return res;
}

for (const duration of [1, 3, 7]) {
  test(duration + "-day preview contains three distinct measured choices per meal", async () => {
    const { code, data } = await request({ duration });
    assert.equal(code, 200);
    assert.equal(data.days.length, duration);
    for (const day of data.days) for (const type of types) {
      const options = day[type + "Options"];
      assert.equal(options.length, 3);
      assert.equal(new Set(options.map(o => o.name)).size, 3);
      for (const option of options) {
        assert.ok(option.nutrition.calories > 0);
        assert.ok(option.instructions.length > 0);
        for (const item of option.ingredients) {
          assert.ok(ingredients.split(", ").includes(item.name));
          assert.match(item.quantity, /^\d+ g$/);
        }
      }
    }
    if (duration > 1) assert.notEqual(data.days[0].breakfast, data.days[1].breakfast);
  });
}

test("provider timeout is bounded to one request for seven days", async t => {
  process.env.OPENROUTER_API_KEY = "mock";
  process.env.OPENROUTER_TIMEOUT_MS = "25";
  const fetch = t.mock.method(global, "fetch", (_, { signal }) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("missed deadline")), 1500);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); });
  }));
  const result = await request({ duration: 7 });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  assert.equal(result.code, 200);
  assert.equal(result.data.generatedBy, "local-fallback");
});

test("partial AI output is validated and filled from approved ingredients", async t => {
  process.env.OPENROUTER_API_KEY = "mock";
  const dish = name => ({ name: name + " dish", instructions: ["Rinse the grain.", "Steam until tender.", "Serve warm."], ingredients: [{ name, quantity: "60 g" }] });
  const content = JSON.stringify({ lunch: [dish("rice"), dish("broccoli"), { ...dish("onion"), instructions: [] }, null], dinner: {} });
  t.mock.method(global, "fetch", async () => Response.json({ choices: [{ message: { content } }] }));
  const { data } = await request();
  assert.equal(data.days[0].lunch, "rice dish");
  assert.equal(data.days[0].lunchOptions.length, 3);
  assert.ok(!JSON.stringify(data).includes("broccoli"));
  assert.ok(!JSON.stringify(data).includes("onion dish"));
});

test("sparse pantry gets guidance, recommended mode respects diet", async () => {
  const body = { availableIngredients: "rice", recommendedIngredients: "onion, tomato, potato, paneer", diet: "vegan" };
  assert.equal((await request(body)).code, 422);
  const result = await request({ ...body, ingredientMode: "recommended" });
  assert.equal(result.code, 200);
  assert.ok(!JSON.stringify(result.data).includes("paneer"));
  assert.equal((await request({ availableIngredients: "egg, rice" })).code, 400);
});

test("save preserves third choice and builds groceries without another AI request", async t => {
  const { data } = await request();
  const day = data.days[0];
  day.lunch = day.lunchOptions[2].name;
  t.mock.method(MealPlan, "create", async doc => ({ ...doc, _id: "plan" }));
  t.mock.method(Recipe, "find", () => ({ lean: async () => [] }));
  t.mock.method(Grocery, "findOne", async () => null);
  const update = t.mock.method(Grocery, "findOneAndUpdate", async () => ({}));
  process.env.OPENROUTER_API_KEY = "mock";
  const fetch = t.mock.method(global, "fetch", async () => { throw Error("Unexpected fetch"); });
  const saved = await request({ previewOnly: false, selectedDays: data.days });
  assert.equal(saved.code, 201);
  const meal = saved.data.mealPlan.meals[0];
  assert.equal(meal.lunch, day.lunchOptions[2].name);
  assert.deepEqual(meal.lunchIngredients, day.lunchOptions[2].ingredients);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 0);
  day.lunch = "unselected dish";
  assert.equal((await request({ previewOnly: false, selectedDays: data.days })).code, 422);
});

test("expired ingredients are excluded and non-JSON provider failures recover", async t => {
  Pantry.find.mock.mockImplementation(() => ({
    select() { return this; }, lean: async () => [{ name: "paneer" }],
  }));
  process.env.OPENROUTER_API_KEY = "mock";
  t.mock.method(global, "fetch", async () => new Response("Service unavailable", { status: 503 }));
  const { code, data } = await request({ goal: "weight-gain", duration: 7 });
  assert.equal(code, 200);
  assert.equal(data.generatedBy, "local-fallback");
  assert.ok(!JSON.stringify(data.days).toLowerCase().includes("paneer"));
});

const sixItems = "capsicum, carrot, onion, rice, salt, toor dal";
const { dishKey, distributeChoices } = require("../services/mealPlan/varietyService");

test("three days with the six-item pantry use 27 different dishes for every goal", async () => {
  for (const goal of ["weight-loss", "weight-gain", "muscle-gain", "healthy-eating", "maintenance"]) {
    const { code, data } = await request({ goal, duration: 3, availableIngredients: sixItems });
    assert.equal(code, 200);
    const options = data.days.flatMap(day => types.flatMap(type => day[type + "Options"]));
    assert.equal(new Set(options.map(dishKey)).size, 27);
    for (const option of options) {
      assert.ok(option.nutrition.calories > 0);
        assert.ok(option.instructions.length > 0);
      for (const item of option.ingredients) assert.ok(sixItems.split(", ").includes(item.name));
    }
  }
});

test("a week with a limited pantry keeps three per meal and nine distinct dishes each day", async () => {
  const { code, data } = await request({ duration: 7, diet: "vegan", availableIngredients: sixItems });
  assert.equal(code, 200);
  for (const day of data.days) {
    const choices = types.flatMap(type => day[type + "Options"]);
    assert.equal(new Set(choices.map(dishKey)).size, 9);
  }
});

test("a shared dish is left for the category that has no alternative", () => {
  const days = [{ day: 1 }];
  const dishes = names => names.map(name => ({ name }));
  distributeChoices(days, {
    breakfast: dishes(["Paneer Bhurji", "Poha", "Upma", "Chilla"]),
    dinner: dishes(["Paneer Bhurji", "Pulao", "Dal"]),
  });
  assert.deepEqual(days[0].breakfastOptions.map(o => o.name).sort(), ["Chilla", "Poha", "Upma"]);
  assert.ok(days[0].dinnerOptions.some(option => option.name === "Paneer Bhurji"));
});


test("new AI dish survives preview, save and reopen without another provider call", async t => {
  const { generateRecipe } = require("../controllers/user/aiController");
  const planId = "507f1f77bcf86cd799439011";
  const dish = {
    name: "Carrot Rice Petal Cakes", prepTime: "30 minutes",
    ingredients: [{ name: "rice", quantity: "72 g" }, { name: "carrot", quantity: "43 g" }],
    instructions: ["Steam the rice until soft.", "Mix with grated carrot and shape into petals.", "Bake until firm."],
  };
  process.env.OPENROUTER_API_KEY = "mock";
  const provider = t.mock.method(global, "fetch", async () => Response.json({
    choices: [{ message: { content: JSON.stringify({ lunch: [dish] }) } }]
  }));
  const { data } = await request();
  const days = JSON.parse(JSON.stringify(data.days));
  assert.equal(days[0].lunch, dish.name);
  provider.mock.mockImplementation(async () => { throw Error("AI offline"); });
  t.mock.method(MealPlan, "create", async doc => ({ ...doc, _id: planId }));
  t.mock.method(Recipe, "find", () => ({ lean: async () => [] }));
  t.mock.method(Grocery, "findOne", async () => null);
  t.mock.method(Grocery, "findOneAndUpdate", async () => ({}));
  const saved = await request({ previewOnly: false, selectedDays: days });
  assert.equal(saved.code, 201);
  const plan = JSON.parse(JSON.stringify(saved.data.mealPlan));
  t.mock.method(MealPlan, "findOne", filter => ({
    lean: async () => filter._id === planId && filter.user === "demo" ? plan : null
  }));
  let stored;
  t.mock.method(Recipe, "findOne", filter => ({ lean: async () =>
    stored && JSON.stringify(filter.instructions) === JSON.stringify(stored.instructions) ? stored : null }));
  t.mock.method(Recipe, "create", async fields => {
    const doc = new Recipe({ ...fields, createdBy: planId });
    await doc.validate();
    stored = doc.toObject();
    return stored;
  });
  async function open(user = "demo", mealName = dish.name) {
    const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    await generateRecipe({ user: { id: user }, body: {
      planId, day: "1", mealType: "lunch", mealName, ingredients: "unrelated input"
    } }, res);
    return res;
  }
  assert.equal((await open("someone else")).code, 404);
  assert.equal((await open("demo", "Old selection")).code, 409);
  const result = await open();
  assert.equal(result.code, 201);
  assert.equal(result.data.recipe.name, dish.name);
  assert.deepEqual(result.data.recipe.ingredients, ["72 g rice", "43 g carrot"]);
  assert.deepEqual(result.data.recipe.instructions, dish.instructions);
  assert.equal((await open()).data.reused, true);
  assert.equal(provider.mock.callCount(), 1);
});
