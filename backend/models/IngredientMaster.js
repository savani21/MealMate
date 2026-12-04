const mongoose = require("mongoose");
module.exports = mongoose.model("IngredientMaster", new mongoose.Schema({
 name: { type: String, required: true },
 normalizedName: { type: String, required: true, unique: true },
 aliases: { type: [String], default: [] },
 category: { type: String, default: "Other" },
 supportedUnits: { type: [String], default: ["g","kg","ml","l","piece","cup","tbsp","tsp"] },
 isActive: { type: Boolean, default: true }
}, { timestamps: true }));
