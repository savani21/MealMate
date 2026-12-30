const test = require("node:test");
const assert = require("node:assert/strict");
const { buildLocalOptions } = require("../services/mealPlan/localFallbackService");
const { plannedRecipe } = require("../services/mealPlan/plannedRecipe");
const { buildCuratedFallback } = require("../utils/curatedFallbackRecipes");

const pantry = "rice,onion,tomato,potato,carrot,capsicum,toor dal,salt,moong dal,egg,oats,banana,milk,wheat flour,poha,rava,besan,paneer,bread,dalia,methi,noodles,pasta,chicken,rajma,chana,cumin,curd,peas".split(",");
for (const category of ["breakfast", "lunch", "dinner"]) {
  test("every local " + category + " has its own measured recipe", () => {
    const options = buildLocalOptions(pantry, category, "non-vegetarian");
    assert.ok(options.length >= 25);
    for (const option of options) {
      const ingredients = option.ingredients.map(i => i.name).join(", ");
      const recipe = plannedRecipe({ mealName: option.name, category, ingredients, diet: "non-vegetarian" });
      assert.equal(recipe?.name, option.name, option.name);
      assert.deepEqual(recipe.ingredients, option.ingredients.map(i => i.quantity + " " + i.name));
      assert.ok(recipe.instructions.length);
    }
  });
}

test("shared ingredients never substitute a different title", () => {
  const input = { mealName: "Roasted Tomato Rice", ingredients: "rice,tomato", category: "lunch", diet: "vegetarian" };
  assert.equal(buildCuratedFallback(input), null);
  assert.equal(plannedRecipe(input), null);
  assert.equal(plannedRecipe({ ...input, mealName: "Tomato Rice" }).name, "Tomato Rice");
  assert.ok(buildCuratedFallback({ ...input, mealName: "" }).name);
});

test("named generation skips AI locally and rejects unrelated AI results", async t => {
  const Recipe = require("../models/user/Recipe");
  const alerts = require("../services/adminAlertService");
  t.mock.method(alerts, "createAdminAlert", async () => {});
  const { generateRecipe } = require("../controllers/user/aiController");
  const saved = [];
  t.mock.method(Recipe, "find", () => ({ sort() { return this; }, lean: async () => [] }));
  t.mock.method(Recipe, "create", async data => { saved.push(data); return data; });
  const previous = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "test";
  t.after(() => {
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  });
  const provider = t.mock.method(global, "fetch", async () => ({
    ok: true, text: async () => JSON.stringify({ choices: [{ message: {
      content: JSON.stringify({ name: "Vegetable Pulao", ingredients: ["rice"], instructions: ["Steam rice."] })
    } }] })
  }));
  const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
  const request = mealName => generateRecipe({ user: { id: "demo" }, body: {
    mealName, ingredients: "rice, tomato", category: "lunch", diet: "vegetarian"
  } }, res);
  await request("Tomato Rice");
  assert.equal(res.code, 201);
  assert.equal(saved[0].name, "Tomato Rice");
  assert.equal(provider.mock.callCount(), 0);
  await request("Roasted Tomato Rice");
  assert.equal(provider.mock.callCount(), 1);
  assert.equal(res.code, 422);
  assert.equal(saved.length, 1);
});
