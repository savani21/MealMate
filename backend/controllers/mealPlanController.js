const MealPlan = require("../models/MealPlan");
const { generateWithOpenRouter } = require("../services/mealPlan/aiProviderService");
const { normalizeIngredientName, isCommonHouseholdIngredient } = require("../utils/ingredientMatcher");
const Recipe = require("../models/user/Recipe");
const PantryItem = require("../models/user/PantryItem");
const { getLocalDayStartUtc } = require("../utils/pantryExpiry");
const { parseIngredient, estimateRecipeNutrition } = require("../services/nutritionEstimator");
const { attachMealNutrition } = require("../services/mealPlan/nutritionService");
const { DIET_RULES, DIET_FORBIDDEN } = require("../services/mealPlan/validationService");
const {
  upsertGroceryListForMealPlan,
} = require("./user/groceryController");



function cleanList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}



function isPlanMealEditable(mealPlan, dayNumber, mealType, now = new Date()) {
  if (!mealPlan || mealPlan.isArchived || !mealPlan.createdAt) return false;
  const start = new Date(mealPlan.createdAt);
  if (Number.isNaN(start.getTime())) return false;
  const startDate = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const elapsedDays = Math.floor((todayDate - startDate) / 86400000);
  const day = Number(dayNumber);
  if (!Number.isInteger(day) || day < 1 || day > Number(mealPlan.duration)) return false;
  if (day > elapsedDays + 1) return true;
  if (day < elapsedDays + 1) return false;
  const mealStartHours = { breakfast: 8, lunch: 13, dinner: 20 };
  const startHour = mealStartHours[mealType];
  return startHour !== undefined && now.getHours() < startHour;
}

const { dishKey, distributeChoices } = require("../services/mealPlan/varietyService");
const { localInstructions, validInstructions } = require("../services/mealPlan/plannedRecipe");
const { buildLocalOptions } = require("../services/mealPlan/localFallbackService");


exports.createMealPlan = async (req, res) => {
  try {
    const {
      goal,
      diet,
      ingredients,
      availableIngredients,
      recommendedIngredients,
      ingredientMode,
      duration,
    } = req.body;

    if (!["vegetarian", "vegan", "non-vegetarian", "eggetarian"].includes(diet)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid diet type.",
      });
    }

    if (!goal || !diet || !duration) {
      return res.status(400).json({
        success: false,
        message: "Goal, diet and duration are required",
      });
    }

    if (![1, 3, 7].includes(Number(duration))) {
      return res.status(400).json({
        success: false,
        message: "Meal plan duration must be 1, 3 or 7 days.",
      });
    }

    const requestedAvailable = cleanList(availableIngredients ?? ingredients).filter((item) => !isCommonHouseholdIngredient(item));
    const expiredPantryItems = await PantryItem.find({ user: req.user.id, expiryDate: { $lt: getLocalDayStartUtc() } }).select("name").lean();
    const expiredPantryNames = new Set(expiredPantryItems.map((item) => normalizeIngredientName(item.name)));
    const available = requestedAvailable.filter((name) => !expiredPantryNames.has(normalizeIngredientName(name)));
    // Pantry ingredients are user-confirmed; recommended ingredients are filtered
    // to the selected diet so stale or unfiltered suggestions cannot block planning.
    const recommended = cleanList(recommendedIngredients).filter((item) => !isCommonHouseholdIngredient(item)).filter(
      (ingredient) => !DIET_FORBIDDEN[diet]?.test(ingredient)
    );
    const allowedPool = ingredientMode === "recommended"
      ? [...new Set([...available, ...recommended])]
      : available;

    const invalidDietIngredients = available.filter(
      (ingredient) => DIET_FORBIDDEN[diet]?.test(ingredient)
    );
    if (invalidDietIngredients.length > 0) {
      return res.status(400).json({
        success: false,
        message: `These selected ingredients are not allowed with the selected ${diet} diet: ${invalidDietIngredients.join(", ")}.`,
        invalidIngredients: invalidDietIngredients,
      });
    }

    if (!available.length) {
      return res.status(400).json({
        success: false,
        message: "At least one available ingredient is required",
      });
    }

    const types = ["breakfast", "lunch", "dinner"];
    const selected = req.body.selectedDays;
    const savingSelection = selected !== undefined;
    const allowedNames = new Set(allowedPool.map(normalizeIngredientName));
    const validOption = (option) => {
      if (!validInstructions(option?.instructions) ||
          DIET_FORBIDDEN[diet]?.test(option.instructions.join(" ")) ||
          typeof option?.name !== "string" || !option.name.trim() ||
          (option.prepTime != null && typeof option.prepTime !== "string") ||
          (option.description != null && typeof option.description !== "string") ||
          DIET_FORBIDDEN[diet]?.test(option.name) ||
          !Array.isArray(option.ingredients) || !option.ingredients.length) return false;
      return option.ingredients.every(item => {
        if (typeof item?.quantity !== "string" || typeof item.name !== "string" || !allowedNames.has(normalizeIngredientName(item.name)) ||
            DIET_FORBIDDEN[diet]?.test(item.name)) return false;
        const parsed = parseIngredient(item);
        // A measured ingredient can be absent from the nutrition catalogue.
        // The estimator flags those as partial instead of discarding the dish.
        return parsed?.grams > 0 ||
          (parsed?.error === "Ingredient not in nutrition catalogue" && /^\d/.test(item.quantity));
      });
    };
    let generatedBy = "user-selected";
    let days;
    if (savingSelection) {
      if (!Array.isArray(selected) || selected.length !== Number(duration) ||
          selected.some((day, i) => day?.day !== i + 1)) {
        return res.status(422).json({ success: false, message: "Please preview the selected duration again." });
      }
      days = selected;
    } else {
      // One small set of AI suggestions for the entire plan. A provider outage
      // or malformed response must never prevent use of the local catalogue.
      let suggestions;
      try {
        suggestions = await generateWithOpenRouter(`
Suggest one Indian home-style recipe each for breakfast, lunch and dinner.
Goal: ${goal}. Diet: ${diet}. ${DIET_RULES[diet]}
Use only these exact ingredient names: ${JSON.stringify(allowedPool)}.
Prefer these pantry items: ${JSON.stringify(available)}.
Return JSON with keys breakfast, lunch and dinner, each an array of options shaped like
{"name":"dish","description":"short description","prepTime":"20 minutes","servings":1,
"ingredients":[{"name":"ingredient","quantity":"60 g","state":"raw"}],
"instructions":["First preparation step","Next cooking step","How to finish the dish"]}.
Write 3 to 5 short, specific cooking steps for that exact dish using only its listed ingredients and water.
All quantities are for one serving.
Include all ingredients with measured quantities. Use [] if impossible.`, 1, 1800);
      } catch (error) {
        console.warn("Using local meal options:", error.message);
      }
      generatedBy = process.env.OPENROUTER_API_KEY ? "local-fallback" : "local-no-api-key";
      days = Array.from({ length: Number(duration) }, (_, i) => ({ day: i + 1 }));
      const menus = {};
      const pantry = new Set(available.map(normalizeIngredientName));
      for (const type of types) {
        const ai = Array.isArray(suggestions?.[type]) ? suggestions[type].filter(validOption).map(option => ({ ...option, servings: 1 })) : [];
        if (ai.length) generatedBy = "openrouter";
        const local = buildLocalOptions(allowedPool, type, diet)
          .map(option => ({ ...option, instructions: localInstructions(option) }))
          .filter(validOption);
        // Prefer recipes using what the user already has, even in recommended mode.
        const score = option => {
          const names = option.ingredients.map(i => normalizeIngredientName(i.name));
          const matches = names.filter(name => pantry.has(name)).length;
          const protein = names.some(name => /dal|paneer|egg|chicken|tofu|besan/.test(name));
          if (goal === "muscle-gain" && protein) return matches + 2;
          if (goal === "weight-gain" || goal === "weight-loss") {
            const estimate = estimateRecipeNutrition(option.ingredients, 1);
            if (estimate.status === "estimated") {
              return matches + (goal === "weight-gain" ? 1 : -1) * estimate.calories / 500;
            }
          }
          return matches;
        };
        const ranked = local.map(option => ({ option, score: score(option) }))
          .sort((a, b) => b.score - a.score);
        const candidates = [...ai, ...ranked.map(entry => entry.option)];
        const unique = new Map();
        for (const option of candidates) {
          const key = dishKey(option);
          if (!unique.has(key)) unique.set(key, option);
        }
        const choices = [...unique.values()];
        if (choices.length < 3) {
          return res.status(422).json({
            success: false,
            message: `For three ${type} choices, add more ingredients such as rice, potato, tomato and onion, or use Available + Recommended Ingredients.`,
          });
        }
        menus[type] = choices;
      }
      distributeChoices(days, menus);
    }

    // Validate the exact selection again on save, without calling the provider
    // or silently replacing a choice if the pantry changed after preview.
    for (const day of days) {
      for (const type of types) {
        const options = day[type + "Options"];
        if (!Array.isArray(options) || options.length !== 3 || !options.every(validOption) ||
            new Set(options.map(o => o.name.trim().toLowerCase())).size !== 3 ||
            !options.some(o => o.name === day[type])) {
          return res.status(422).json({
            success: false, message: "These choices are no longer valid. Check your ingredients and preview again.",
          });
        }
        day[type + "Ingredients"] = options.find(o => o.name === day[type]).ingredients;
        // Keep preview and save independent of remote nutrition lookups.
        for (const option of options) await attachMealNutrition(option, false);
      }
    }

    if (req.body.previewOnly === true) {
      return res.status(200).json({
        success: true,
        preview: true,
        generatedBy,
        days,
        message: "Choose one recipe for breakfast, lunch and dinner.",
      });
    }

    const mealPlan = await MealPlan.create({
      user: req.user.id,
      goal,
      diet,
      availableIngredients: available.join(", "),
      recommendedIngredients: recommended.join(", "),
      ingredients: allowedPool.join(", "),
      duration: Number(duration),
      meals: days,
    });

    try {
      await upsertGroceryListForMealPlan(mealPlan);
    } catch (groceryError) {
      await MealPlan.deleteOne({ _id: mealPlan._id, user: req.user.id });
      throw new Error(
        `Meal plan was generated, but the grocery list could not be created: ${groceryError.message}`
      );
    }


    res.status(201).json({
      success: true,
      message:
        generatedBy === "openrouter"
          ? "AI meal plan generated successfully"
          : "Meal plan generated successfully",
      generatedBy,
      mealPlan,
    });
  } catch (err) {
    console.error("Meal Plan Error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getMyMealPlans = async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === "true";
    const filter = { user: req.user.id };
    if (!includeArchived) filter.isArchived = false;

    const mealPlans = await MealPlan.find(filter).sort({ createdAt: -1 });
    res.status(200).json({ success: true, mealPlans });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getMyMealPlanById = async (req, res) => {
  try {
    const mealPlan = await MealPlan.findOne({
      _id: req.params.id,
      user: req.user.id,
    });
    if (!mealPlan) {
      return res.status(404).json({
        success: false,
        message: "Meal plan not found",
      });
    }
    res.status(200).json({ success: true, mealPlan });
  } catch (err) {
    console.error("Get Meal Plan Error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.archiveMyMealPlan = async (req, res) => {
  try {
    const mealPlan = await MealPlan.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id, isArchived: false },
      { isArchived: true },
      { returnDocument: "after" }
    );
    if (!mealPlan) {
      return res.status(404).json({
        success: false,
        message: "Active meal plan not found",
      });
    }
    res.status(200).json({
      success: true,
      message: "Meal plan archived successfully",
      mealPlan,
    });
  } catch (err) {
    console.error("Archive Meal Plan Error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.restoreMyMealPlan = async (req, res) => {
  try {
    const mealPlan = await MealPlan.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id, isArchived: true },
      { isArchived: false },
      { returnDocument: "after" }
    );
    if (!mealPlan) {
      return res.status(404).json({
        success: false,
        message: "Archived meal plan not found",
      });
    }
    res.status(200).json({
      success: true,
      message: "Meal plan restored successfully",
      mealPlan,
    });
  } catch (err) {
    console.error("Restore Meal Plan Error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteMyMealPlan = async (req, res) => {
  try {
    const mealPlan = await MealPlan.findOneAndDelete({
      _id: req.params.id,
      user: req.user.id,
    });
    if (!mealPlan) {
      return res.status(404).json({
        success: false,
        message: "Meal plan not found",
      });
    }
    res.status(200).json({
      success: true,
      message: "Meal plan deleted successfully",
    });
  } catch (err) {
    console.error("Delete Meal Plan Error:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateMealSelection = async (req, res) => {
  try {
    const { day, option, recipeId } = req.body;
    const rawMealType = String(req.body.mealType || "").trim().toLowerCase();
    const mealTypeAliases = { morning: "breakfast", noon: "lunch", evening: "dinner" };
    const mealType = mealTypeAliases[rawMealType] || rawMealType;
    const allowedTypes = ["breakfast", "lunch", "dinner"];
    if (!allowedTypes.includes(mealType)) {
      console.error("Invalid meal selection payload:", { day, mealType: req.body.mealType, hasRecipeId: Boolean(recipeId), hasOption: Boolean(option?.name) });
      return res.status(400).json({ success: false, message: "A valid meal type (breakfast, lunch or dinner) is required." });
    }
    const mealPlan = await MealPlan.findOne({ _id: req.params.id, user: req.user.id });
    if (!mealPlan) return res.status(404).json({ success: false, message: "Meal plan not found." });
    const dayPlan = mealPlan.meals.find((item) => Number(item.day) === Number(day));
    if (!dayPlan) return res.status(404).json({ success: false, message: "Meal-plan day not found." });
    if (!isPlanMealEditable(mealPlan, day, mealType)) {
      return res.status(403).json({
        success: false,
        message: "Only future meals in an active plan can be changed. Meals whose scheduled time has passed are locked.",
      });
    }
    let selected;
    if (recipeId) {
      const recipe = await Recipe.findById(recipeId).lean();
      if (!recipe) return res.status(404).json({ success: false, message: "Recipe not found." });
      const recipeDiet = String(recipe.diet || "").toLowerCase();
      const planDiet = String(mealPlan.diet || "").toLowerCase();
      if (recipeDiet && recipeDiet !== "any" && recipeDiet !== planDiet) {
        return res.status(400).json({ success: false, message: "This recipe does not match your meal plan diet." });
      }
      selected = {
        name: recipe.name,
        description: recipe.description || "Selected from MealMate recipes",
        instructions: recipe.instructions || [],
        prepTime: recipe.prepTime || "",
        ingredients: (recipe.ingredients || []).map((name) => ({ name, quantity: "as needed" })),
        servings: Number(recipe.servings) || 1,
        nutrition: recipe.nutrition || null,
      };
      if (!selected.nutrition) await attachMealNutrition(selected, true);
      const options = Array.isArray(dayPlan[mealType + "Options"]) ? dayPlan[mealType + "Options"] : [];
      dayPlan[mealType + "Options"] = [selected, ...options.filter((item) => item.name !== selected.name)].slice(0, 3);
    } else {
      if (!option || !option.name) return res.status(400).json({ success: false, message: "A valid alternative meal is required." });
      const options = dayPlan[mealType + "Options"] || [];
      selected = options.find((item) => item.name === option.name);
      if (!selected) return res.status(400).json({ success: false, message: "The selected option is not part of this meal plan." });
    }
    if (!recipeId) await attachMealNutrition(selected, true);
    else if (!selected.nutrition) await attachMealNutrition(selected, true);
    dayPlan[mealType] = selected.name;
    dayPlan[mealType + "Ingredients"] = selected.ingredients || [];
    mealPlan.markModified("meals");
    await mealPlan.save();
    try {
      await upsertGroceryListForMealPlan(mealPlan);
    } catch (groceryError) {
      console.error("Meal selection saved, but grocery synchronization failed:", groceryError);
    }
    res.json({ success: true, message: "Meal selection saved.", mealPlan });
  } catch (error) {
    console.error("UPDATE MEAL SELECTION ERROR:", error);
    res.status(500).json({ success: false, message: "Failed to save meal selection." });
  }
};
