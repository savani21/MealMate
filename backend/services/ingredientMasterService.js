const mongoose = require("mongoose");
const Master = require("../models/IngredientMaster");
const Pantry = require("../models/user/PantryItem");
const Store = require("../models/store/StoreProduct");
const { normalizeIngredientName, isCommonHouseholdIngredient } = require("../utils/ingredientMatcher");
const groups = {
 Grains: "rice|brown rice|wheat flour|rice flour|maida|semolina|oats|poha|millet|quinoa|bread|pasta|noodles|corn flour|besan|ragi|bajra|jowar",
 Vegetables: "potato|sweet potato|onion|tomato|capsicum|carrot|spinach|peas|cauliflower|cabbage|broccoli|cucumber|beetroot|brinjal|okra|bottle gourd|bitter gourd|pumpkin|radish|mushroom|corn|green bean|ginger|garlic|green chili|coriander leaf|mint|curry leaf|lemon",
 Pulses: "toor dal|moong dal|urad dal|chana dal|masoor dal|chickpea|rajma|lentil|soybean|sprouts",
 Dairy: "milk|paneer|curd|yogurt|butter|ghee|cheese|cream|buttermilk",
 Protein: "egg|chicken|fish|tofu|mutton|prawn",
 Fruits: "apple|banana|mango|orange|papaya|grape|pineapple|guava|pomegranate|strawberry|coconut|avocado|pear|watermelon",
 Essentials: "oil|olive oil|salt|sugar|jaggery|honey|cumin|mustard seed|turmeric|red chili powder|coriander powder|garam masala|black pepper|cardamom|cinnamon|clove|bay leaf|asafoetida|fenugreek|sesame seed|peanut|almond|cashew|raisin|walnut|vinegar|soy sauce|baking powder|baking soda|tamarind|tea|coffee|cocoa powder"
};
const aliases = { rice:["rise","basmati rice","long grain rice"], tomato:["tamato","tomatoes"], potato:["aloo","batata","potatoes"], onion:["kanda","onions"], "wheat flour":["atta"], "toor dal":["tuvar dal","tur dal"], oil:["cooking oil","vegetable oil"], egg:["eggs"], peas:["green peas"] };
let pending;
async function ensureMaster() {
 if (pending) return pending;
 pending = (async () => {
  const entries = new Map();
  const add = (name, category) => {
   const key = normalizeIngredientName(name);
   if (!key || isCommonHouseholdIngredient(key) || entries.has(key)) return;
   entries.set(key, { name: key.replace(/\b\w/g, c => c.toUpperCase()), normalizedName:key, category, aliases:aliases[key] || [], isActive:true });
  };
  for (const [category, names] of Object.entries(groups)) for (const name of names.split("|")) add(name, category);
  for (const product of await Store.find({isActive:true}).select("name category").lean()) add(product.name, product.category);
  await Master.bulkWrite([...entries.values()].map(entry => ({updateOne:{filter:{normalizedName:entry.normalizedName},update:{$setOnInsert:entry},upsert:true}})), {ordered:false});
 })();
 try { await pending; } finally { pending = null; }
}
async function listIngredients() { await ensureMaster(); return Master.find({isActive:true}).sort({name:1}).lean(); }
async function resolveIngredient(id) { if (!mongoose.isValidObjectId(id)) return null; await ensureMaster(); return Master.findOne({_id:id,isActive:true}); }
async function migratePantry(user) {
 const master = await listIngredients();
 const map = new Map(master.map(item => [item.normalizedName,item]));
 const batches = await Pantry.find({user,ingredientId:null}).select("name").lean();
 const operations = batches.flatMap(batch => {
  const match = map.get(normalizeIngredientName(batch.name));
  return match ? [{updateOne:{filter:{_id:batch._id,user,ingredientId:null,name:batch.name},update:{$set:{name:match.normalizedName,ingredientId:match._id}}}}] : [];
 });
 if (operations.length) await Pantry.bulkWrite(operations,{ordered:false});
}
module.exports = { listIngredients, resolveIngredient, migratePantry };
