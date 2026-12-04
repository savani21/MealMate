const { listIngredients, resolveIngredient, migratePantry } = require("../../services/ingredientMasterService");
const PantryItem = require("../../models/user/PantryItem");
const { processDueOrders } = require("./orderController");
const { normalizeIngredientName, isCommonHouseholdIngredient } = require("../../utils/ingredientMatcher");
const { toComparableQuantity } = require("../../utils/quantityConversion");
const { activePantryQuery, getLocalDayStartUtc } = require("../../utils/pantryExpiry");

exports.listPantry = async (req, res) => {
  try {
    await processDueOrders();
    await migratePantry(req.user.id);
    const items = await PantryItem.find({ user: req.user.id }).sort({ name: 1 }).lean();
    res.json({ items });
  } catch (error) {
    res.status(500).json({ message: "Failed to load pantry", error: error.message });
  }
};

exports.addPantryItem = async (req, res) => {
  try {
    const ingredient = await resolveIngredient(req.body.ingredientId);
    if (!ingredient) return res.status(400).json({ message: "Select an ingredient from the master list." });
    const name = ingredient.normalizedName;
    const quantity = Number(req.body.quantity);
    const unit = String(req.body.unit || "").trim().toLowerCase();
    const expiryDate = req.body.expiryDate ? new Date(req.body.expiryDate) : null;
    if (req.body.expiryDate && Number.isNaN(expiryDate.getTime())) return res.status(400).json({ message: "Enter a valid expiry date." });
    if (!name || !unit || !Number.isFinite(quantity) || quantity <= 0) {
      return res.status(400).json({ message: "Ingredient name, positive quantity and unit are required." });
    }
    // Each addition is a distinct stock batch. This preserves the expiry date
    // of older stock and prevents fresh stock inheriting an expired date.
    const item = await PantryItem.create({ user: req.user.id, ingredientId: ingredient._id, name, quantity, unit, expiryDate });
    res.status(201).json({ message: "New pantry batch added", item });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "Could not create a separate pantry batch. Please retry." });
    res.status(500).json({ message: "Failed to add ingredient", error: error.message });
  }
};

exports.updatePantryItem = async (req, res) => {
  try {
    const updates = {};
    if (req.body.name !== undefined || req.body.ingredientId !== undefined) {
      const ingredient = await resolveIngredient(req.body.ingredientId);
      if (!ingredient) return res.status(400).json({ message: "Select an ingredient from the master list." });
      updates.name = ingredient.normalizedName;
      updates.ingredientId = ingredient._id;
    }
    if (req.body.unit !== undefined) updates.unit = String(req.body.unit).trim().toLowerCase();
    if (req.body.expiryDate !== undefined) {
      if (req.body.expiryDate === null || req.body.expiryDate === "") updates.expiryDate = null;
      else { const expiryDate = new Date(req.body.expiryDate); if (Number.isNaN(expiryDate.getTime())) return res.status(400).json({ message: "Enter a valid expiry date." }); updates.expiryDate = expiryDate; }
    }
    if (req.body.quantity !== undefined) {
      const quantity = Number(req.body.quantity);
      if (!Number.isFinite(quantity) || quantity < 0) return res.status(400).json({ message: "Quantity must be zero or greater." });
      updates.quantity = quantity;
    }
    const item = await PantryItem.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id }, { $set: updates },
      { returnDocument: "after", runValidators: true }
    );
    if (!item) return res.status(404).json({ message: "Pantry ingredient not found." });
    res.json({ message: "Pantry ingredient updated", item });
  } catch (error) {
    res.status(500).json({ message: "Failed to update ingredient", error: error.message });
  }
};

exports.deletePantryItem = async (req, res) => {
  try {
    const item = await PantryItem.findOneAndDelete({ _id: req.params.id, user: req.user.id });
    if (!item) return res.status(404).json({ message: "Pantry ingredient not found." });
    res.json({ message: "Ingredient removed from pantry" });
  } catch (error) {
    res.status(500).json({ message: "Failed to remove ingredient", error: error.message });
  }
};

const Recipe = require("../../models/user/Recipe");

function parseRequiredIngredient(raw) {
  const value = String(raw || "").trim();
  const match = value.match(/^([0-9]+(?:\.[0-9]+)?|[0-9]+\/[0-9]+)\s*(kg|kgs|kilograms?|g|gm|gms|grm|grms|grams?|ml|millilit(?:er|re)s?|l|lit(?:er|re)s?|cups?|tbsp|tblspoons?|tablespoons?|tsp|teaspoons?|pieces?|piece)?\s+(?:of\s+)?(.+)$/i);
  if (!match) return { name: value.toLowerCase(), quantity: null, unit: null };
  const quantity = match[1].includes("/") ? match[1].split("/").reduce((a, b) => Number(a) / Number(b)) : Number(match[1]);
  return { name: match[3].toLowerCase().trim(), quantity, unit: (match[2] || "piece").toLowerCase() };
}

function normalizeAmount(quantity, unit) {
  const normalizedUnit = String(unit || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/\./g, "")
    .trim()
    .replace(/\s+/g, " ");

  if (/^(kg|kgs|kilogram|kilograms)$/.test(normalizedUnit)) return { quantity: quantity * 1000, unit: "g" };
  if (/^(g|gm|gms|gram|grams)$/.test(normalizedUnit)) return { quantity, unit: "g" };
  if (/^(l|liter|liters|litre|litres)$/.test(normalizedUnit)) return { quantity: quantity * 1000, unit: "ml" };
  if (/^(ml|milliliter|milliliters|millilitre|millilitres)$/.test(normalizedUnit)) return { quantity, unit: "ml" };
  // Use millilitres as the common base for household volume measures.
  // Metric cooking cup = 250 ml; tablespoon = 15 ml; teaspoon = 5 ml.
  if (/^(cup|cups)$/.test(normalizedUnit)) return { quantity: quantity * 250, unit: "ml" };
  if (/^(tbsp|tablespoon|tablespoons)$/.test(normalizedUnit)) return { quantity: quantity * 15, unit: "ml" };
  if (/^(tsp|teaspoon|teaspoons)$/.test(normalizedUnit)) return { quantity: quantity * 5, unit: "ml" };
  if (/^(piece|pieces)$/.test(normalizedUnit)) return { quantity, unit: "piece" };
  return { quantity, unit: normalizedUnit };
}




exports.consumeRecipeIngredients = async (req, res) => {
  const changed = [];
  try {
    const [recipe, pantry] = await Promise.all([
      Recipe.findById(req.params.recipeId).lean(),
      PantryItem.find(activePantryQuery(req.user.id)),
    ]);
    if (!recipe) return res.status(404).json({ message: "Recipe not found." });

    const canonical = normalizeIngredientName;
    const toStoredUnit = (amount, normalizedUnit, targetUnit) => {
      const target = String(targetUnit || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/\./g, "").trim();
      if (normalizedUnit === "g" && /^(kg|kgs|kilogram|kilograms)$/.test(target)) return amount / 1000;
      if (normalizedUnit === "ml" && /^(l|litre|litres|liter|liters)$/.test(target)) return amount / 1000;
      return amount;
    };
    const skipped = [];
    const unavailable = [];
    const requirements = [];
    const remainingByBatch = new Map(pantry.map((item) => [String(item._id), Number(item.quantity)]));
    const batchExpiryOrder = (a, b) => {
      if (!a.expiryDate && !b.expiryDate) return 0;
      if (!a.expiryDate) return 1;
      if (!b.expiryDate) return -1;
      return new Date(a.expiryDate) - new Date(b.expiryDate);
    };
    for (const raw of recipe.ingredients || []) {
      const required = parseRequiredIngredient(raw);
      if (isCommonHouseholdIngredient(required.name)) continue;
      if (required.quantity === null) {
        skipped.push(raw);
        continue;
      }
      const need = normalizeAmount(required.quantity, required.unit);
      const candidates = pantry
        .filter((entry) => canonical(entry.name) === canonical(required.name) &&
          remainingByBatch.get(String(entry._id)) > 0)
        .sort(batchExpiryOrder);
      if (!candidates.length) { unavailable.push(raw); continue; }
      const compatible = candidates.filter((entry) => normalizeAmount(remainingByBatch.get(String(entry._id)), entry.unit).unit === need.unit);
      const totalAvailable = compatible.reduce((sum, entry) => sum + normalizeAmount(remainingByBatch.get(String(entry._id)), entry.unit).quantity, 0);
      if (totalAvailable + 0.000001 < need.quantity) {
        unavailable.push(raw);
      }
      let stillNeeded = need.quantity;
      for (const item of compatible) {
        if (stillNeeded <= 0.000001) break;
        const batchId = String(item._id);
        const have = normalizeAmount(remainingByBatch.get(batchId), item.unit);
        const take = Math.min(have.quantity, stillNeeded);
        const storedTake = Math.min(remainingByBatch.get(batchId), take / have.quantity * remainingByBatch.get(batchId));
        remainingByBatch.set(batchId, Math.max(0, remainingByBatch.get(batchId) - storedTake));
        requirements.push({ item, deductQuantity: storedTake, ingredient: raw });
        stillNeeded -= take;
      }
    }

    const grouped = new Map();
    for (const requirement of requirements) {
      const key = String(requirement.item._id);
      const current = grouped.get(key) || { item: requirement.item, deductQuantity: 0, ingredients: [] };
      current.deductQuantity += requirement.deductQuantity;
      current.ingredients.push(requirement.ingredient);
      grouped.set(key, current);
    }
    const deductions = [...grouped.values()];
    for (const deduction of deductions) {
      if (deduction.item.quantity + 0.000001 < deduction.deductQuantity) {
        return res.status(409).json({
          message: "You do not have enough total stock for all quantities required by this recipe.",
          unavailable: deduction.ingredients,
          skipped,
        });
      }
    }

    for (const deduction of deductions) {
      const updated = await PantryItem.findOneAndUpdate(
        { _id: deduction.item._id, user: req.user.id, quantity: { $gte: deduction.deductQuantity }, $or: [{ expiryDate: null }, { expiryDate: { $gte: getLocalDayStartUtc() } }] },
        { $inc: { quantity: -deduction.deductQuantity }, $set: { lastUsedAt: new Date() } },
        { returnDocument: "after" }
      );
      if (!updated) {
        for (const previous of changed) {
          await PantryItem.updateOne({ _id: previous.item._id, user: req.user.id }, { $inc: { quantity: previous.deductQuantity } });
        }
        return res.status(409).json({ message: "Pantry stock changed while cooking. Please refresh and try again." });
      }
      changed.push(deduction);
    }

    const items = await PantryItem.find({ user: req.user.id }).sort({ name: 1 }).lean();
    return res.json({
      message: unavailable.length ? "Cooking completed. Available pantry stock was updated; unrecorded or insufficient ingredients were skipped or partially deducted." : "Cooking completed. Available pantry stock updated where measurable.",
      deducted: deductions.flatMap((item) => item.ingredients),
      skipped,
      unavailable,
      items,
    });
  } catch (error) {
    for (const previous of changed) {
      await PantryItem.updateOne({ _id: previous.item._id, user: req.user.id }, { $inc: { quantity: previous.deductQuantity } }).catch(() => {});
    }
    console.error("Consume recipe ingredients error:", error);
    res.status(500).json({ message: "Could not update pantry quantities.", error: error.message });
  }
};


exports.getExpiryBasedRecipeRecommendations = async (req, res) => {
  try {
    const days = Math.min(30, Math.max(1, Number(req.query.days) || 7));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const throughDate = new Date(today);
    throughDate.setDate(throughDate.getDate() + days);
    throughDate.setHours(23, 59, 59, 999);

    const [expiringItems, recipes] = await Promise.all([
      PantryItem.find({
        user: req.user.id,
        quantity: { $gt: 0 },
        expiryDate: { $gte: today, $lte: throughDate },
      }).sort({ expiryDate: 1 }).lean(),
      Recipe.find().lean(),
    ]);

    const expiringByName = new Map(
      expiringItems.map((item) => [normalizeIngredientName(item.name), item])
    );
    const recommendations = recipes.map((recipe) => {
      const matched = (recipe.ingredients || []).map((raw) => {
        const name = normalizeIngredientName(parseRequiredIngredient(raw).name);
        const item = expiringByName.get(name);
        return item ? {
          pantryItemId: item._id,
          name: item.name,
          expiryDate: item.expiryDate,
          quantity: item.quantity,
          unit: item.unit,
        } : null;
      }).filter(Boolean);
      const uniqueMatched = [...new Map(matched.map((item) => [String(item.pantryItemId), item])).values()];
      if (!uniqueMatched.length) return null;
      const nearestExpiryDate = uniqueMatched.reduce((earliest, item) =>
        !earliest || new Date(item.expiryDate) < new Date(earliest) ? item.expiryDate : earliest, null);
      return { ...recipe, expiringIngredients: uniqueMatched, expiringIngredientCount: uniqueMatched.length, nearestExpiryDate };
    }).filter(Boolean).sort((a, b) =>
      b.expiringIngredientCount - a.expiringIngredientCount ||
      new Date(a.nearestExpiryDate) - new Date(b.nearestExpiryDate)
    );

    return res.json({
      days,
      expiringItems,
      recommendations: recommendations.slice(0, 5),
      message: recommendations.length
        ? "Recipes using ingredients nearing expiry."
        : "No matching recipes found for ingredients nearing expiry.",
    });
  } catch (error) {
    console.error("Expiry-based recipe recommendations error:", error);
    return res.status(500).json({ message: "Could not load expiry-based recipe recommendations." });
  }
};

exports.compareRecipeWithPantry = async (req, res) => {
  try {
    const [recipe, pantry] = await Promise.all([
      Recipe.findById(req.params.recipeId).lean(),
      PantryItem.find({ ...activePantryQuery(req.user.id), quantity: { $gt: 0 } }).lean(),
    ]);
    if (!recipe) return res.status(404).json({ message: "Recipe not found." });

    const pantryByName = new Map();
    for (const item of pantry) {
      const key = normalizeIngredientName(item.name);
      if (!pantryByName.has(key)) pantryByName.set(key, []);
      pantryByName.get(key).push(item);
    }
    const rows = (recipe.ingredients || []).filter((raw) => !isCommonHouseholdIngredient(parseRequiredIngredient(raw).name)).map((raw) => {
      const required = parseRequiredIngredient(raw);
      const batches = pantryByName.get(normalizeIngredientName(required.name)) || [];
      if (!batches.length) return { ingredient: raw, name: normalizeIngredientName(required.name), status: "missing", message: "Not in Pantry" };
      const first = batches[0];
      if (required.quantity === null) return { ingredient: raw, name: normalizeIngredientName(required.name), status: "check", message: "Available - Check Quantity", pantryItemId: first._id, pantryName: first.name, pantryQuantity: batches.reduce((sum, item) => sum + Number(item.quantity || 0), 0), pantryUnit: first.unit, batchCount: batches.length };
      const needed = toComparableQuantity(required.quantity, required.unit);
      if (!needed) return { ingredient: raw, name: normalizeIngredientName(required.name), status: "check", message: "Available — check quantity", pantryItemId: first._id, pantryName: first.name, batchCount: batches.length };
      const compatible = batches.map((item) => ({ item, amount: toComparableQuantity(item.quantity, item.unit) }))
        .filter((entry) => entry.amount && entry.amount.dimension === needed.dimension);
      if (!compatible.length) return { ingredient: raw, name: normalizeIngredientName(required.name), status: "check", message: "Available — check quantity", pantryItemId: first._id, pantryName: first.name, batchCount: batches.length };
      const availableAmount = compatible.reduce((sum, entry) => sum + entry.amount.amount, 0);
      if (availableAmount + 1e-6 >= needed.amount) return { ingredient: raw, name: normalizeIngredientName(required.name), status: "available", message: "In Pantry", pantryItemId: first._id, pantryName: first.name, pantryQuantity: availableAmount, pantryUnit: needed.unit, batchCount: compatible.length };
      const deficit = needed.amount - availableAmount;
      return { ingredient: raw, name: normalizeIngredientName(required.name), status: "partial", message: `Short by ${Number(deficit.toFixed(2))} ${needed.unit}`, pantryItemId: first._id, pantryName: first.name, pantryQuantity: availableAmount, pantryUnit: needed.unit, batchCount: compatible.length, missingQuantity: deficit, missingUnit: needed.unit };
    });

    return res.json({ recipeId: recipe._id, comparison: rows });
  } catch (error) {
    return res.status(500).json({ message: "Failed to compare recipe ingredients", error: error.message });
  }
};

exports.getIngredientMaster = async (req, res) => {
  try { res.json({ items: await listIngredients() }); }
  catch (error) { res.status(500).json({ message: "Could not load ingredient master." }); }
};
