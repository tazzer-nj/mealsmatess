/**
 * Fast, source-backed answers to common kitchen questions. These run before
 * any AI call, so the most repeated questions never wait on a model.
 */
export type MmiFaqEntry = {
  id: string;
  patterns: RegExp[];
  answer: string;
  citations?: string[];
};

export type MmiFaqAnswer = {
  id: string;
  reply: string;
  citations: string[];
  confidence: number;
};

const USDA =
  "https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/food-safety-basics/safe-temperature-chart";
const NHS = "https://www.nhs.uk/live-well/eat-well/food-safety-and-hygiene/";
const FDA = "https://www.fda.gov/consumers/consumer-updates/are-you-storing-food-safely";

const FAQ: MmiFaqEntry[] = [
  {
    id: "chicken-safe-temperature",
    patterns: [
      /\b(chicken|turkey|poultry)\b.*\b(safe|done|cooked|temperature|temp)\b/,
      /\bwhat temperature.*\b(chicken|poultry)\b/,
    ],
    answer:
      "Cook chicken and turkey until the thickest part reaches 74°C (165°F). Check the thigh or breast without touching bone. Let it rest 5 minutes before carving so the juices stay in the meat.",
    citations: [USDA],
  },
  {
    id: "ground-meat-temperature",
    patterns: [
      /\b(mince|ground beef|ground meat|burger|sausage)\b.*\b(safe|done|cooked|temperature|temp)\b/,
    ],
    answer:
      "Cook mince, burgers and sausages to 71°C (160°F) in the centre. Colour is not a reliable test — use a food thermometer. Rest burgers 3 minutes before serving.",
    citations: [USDA],
  },
  {
    id: "steak-temperature",
    patterns: [
      /\b(steak|beef fillet|lamb chop|pork chop)\b.*\b(safe|done|temperature|temp|medium|rare)\b/,
    ],
    answer:
      "Whole beef and lamb cuts are safe at 63°C (145°F) after a 3-minute rest. Pork chops and roasts also need 63°C (145°F) plus a 3-minute rest. Minced meat is different: cook it to 71°C (160°F).",
    citations: [USDA],
  },
  {
    id: "fish-temperature",
    patterns: [/\bfish\b.*\b(safe|done|cooked|temperature|temp|flaky)\b/],
    answer:
      "Fish is done at 63°C (145°F) or when it flakes easily with a fork. Remove it from the heat a little early — residual heat keeps cooking it.",
    citations: [USDA],
  },
  {
    id: "leftover-temperature",
    patterns: [/\b(reheat|reheating|leftover)\b.*\b(temperature|temp|safe|hot)\b/],
    answer:
      "Reheat leftovers to 74°C (165°F) and bring sauces, soups and gravy to a rolling boil. Reheat only the portion you will eat, and never reheat more than once.",
    citations: [USDA],
  },
  {
    id: "fridge-temperature",
    patterns: [/\b(fridge|refrigerator)\b.*\b(temperature|temp|cold|setting)\b/],
    answer:
      "Keep your fridge at 4°C (40°F) or colder and your freezer at -18°C (0°F). Use a fridge thermometer — the dial numbers are not a reliable temperature reading.",
    citations: [FDA],
  },
  {
    id: "leftover-storage",
    patterns: [
      /\bhow long\b.*\b(leftover|leftovers)\b.*\b(fridge|keep|store)\b/,
      /\b(leftover|leftovers)\b.*\bhow long\b/,
    ],
    answer:
      "Most cooked leftovers keep 3–4 days in the fridge. Cool them within 2 hours, store in shallow covered containers, and reheat to 74°C (165°F). If you are unsure, throw it out.",
    citations: [USDA],
  },
  {
    id: "rice-storage",
    patterns: [
      /\b(cooked rice|leftover rice)\b.*\b(fridge|keep|store|safe|reheat)\b/,
      /\bhow long.*\brice\b.*\b(fridge|keep|store)\b/,
    ],
    answer:
      "Cool cooked rice within 1 hour, then refrigerate it for no more than 1 day. Reheat until steaming hot all the way through and do not reheat it twice. Rice left at room temperature can grow Bacillus cereus.",
    citations: [NHS],
  },
  {
    id: "thawing",
    patterns: [/\b(thaw|defrost)\b.*\b(meat|chicken|fish|food|fridge|safe)\b/],
    answer:
      "Thaw meat, chicken and fish in the fridge overnight, in the microwave on defrost and cook immediately, or sealed under cold running water. Never thaw on the kitchen counter. Food thawed in the fridge can be refrozen if it is still cold.",
    citations: [USDA],
  },
  {
    id: "freezer-storage",
    patterns: [
      /\bhow long\b.*\b(freeze|freezer|frozen)\b/,
      /\b(freeze|freezer)\b.*\b(how long|keep|store)\b/,
    ],
    answer:
      "As a guide: cooked meat and stews 2–3 months, raw chicken 9–12 months, raw beef 4–12 months, raw fish 3–6 months, bread 3 months. Freezer burn is safe but dry; wrap tightly and label with the date.",
    citations: [FDA],
  },
  {
    id: "marinade-safety",
    patterns: [/\bmarinade|marinating\b.*\b(safe|reuse|fridge|throw)\b/],
    answer:
      "Marinate in the fridge, never on the counter. Never reuse marinade that touched raw meat unless you boil it for at least 1 minute first. Keep a separate batch for basting.",
    citations: [USDA],
  },
  {
    id: "cross-contamination",
    patterns: [
      /\b(cross[- ]contamination|raw meat|cutting board)\b.*\b(safe|clean|wash|separate)\b/,
    ],
    answer:
      "Use separate boards for raw meat and ready-to-eat food. Wash boards, knives and hands with hot soapy water after raw meat, poultry, fish or eggs. Do not wash raw chicken — splashing spreads bacteria.",
    citations: [NHS],
  },
  {
    id: "hard-boiled-eggs",
    patterns: [
      /\bhow long\b.*\b(boil|hard[- ]boil|cook)\b.*\begg/,
      /\bhard[- ]boiled eggs?\b.*\b(time|long)\b/,
    ],
    answer:
      "Lower eggs into boiling water: 6 minutes for soft-set yolks, 8 minutes for jammy yolks, and 9–12 minutes for firm hard-boiled eggs. Transfer to ice water for 5 minutes to stop cooking and make peeling easier.",
  },
  {
    id: "poached-eggs",
    patterns: [/\bhow (do|to)\b.*\bpoach\b.*\begg/, /\bpoached eggs?\b.*\bhow\b/],
    answer:
      "Use the freshest eggs you can. Bring water to a gentle simmer with a splash of vinegar, swirl it, and slide the egg in from a small cup. Cook 2–3 minutes for a runny yolk, then drain on paper towel.",
  },
  {
    id: "scrambled-eggs",
    patterns: [
      /\bhow (do|to)\b.*\bscramble\b.*\begg/,
      /\bscrambled eggs?\b.*\b(creamy|soft|how)\b/,
    ],
    answer:
      "Cook low and slow: whisk eggs with a pinch of salt, add a little butter to a cold pan, and stir constantly over low heat. Pull the pan off the heat while the eggs still look slightly wet — they finish cooking in the pan.",
  },
  {
    id: "rice-water-ratio",
    patterns: [
      /\b(rice|white rice|basmati|jasmine)\b.*\b(water|ratio|cup)\b/,
      /\bhow much water\b.*\brice\b/,
    ],
    answer:
      "Use 1 part long-grain white rice to 1½–1¾ parts water. Bring to a boil, cover, reduce to the lowest heat and cook 15–18 minutes without stirring. Rest off the heat for 10 minutes, then fluff. Brown rice needs about 1:2 and 35–45 minutes.",
  },
  {
    id: "pasta-time",
    patterns: [/\bhow long\b.*\b(cook|boil)\b.*\bpasta\b/, /\bpasta\b.*\b(al dente|how long)\b/],
    answer:
      "Follow the packet time, then start tasting 2 minutes before it ends. Dried pasta is usually 8–12 minutes; fresh pasta 2–4 minutes. Reserve a cup of pasta water before draining — it helps the sauce cling.",
  },
  {
    id: "pasta-water",
    patterns: [/\bhow much salt\b.*\bpasta water\b/, /\bsalt\b.*\bpasta water\b/],
    answer:
      "Use about 10 g (2 teaspoons) of salt per 4 litres of pasta water. The water should taste lightly seasoned, like the sea but not aggressively salty. Add pasta only when the water is at a rolling boil.",
  },
  {
    id: "beans-cooking",
    patterns: [/\bhow long\b.*\b(cook|boil)\b.*\b(beans|lentils|chickpeas)\b/],
    answer:
      "Soaked dried beans usually take 45–90 minutes; lentils 15–30 minutes; chickpeas 60–90 minutes. Simmer gently, not hard, and add salt near the end. Cooked beans should be tender but not mushy. Never cook kidney beans in a slow cooker without boiling them first for 10 minutes.",
  },
  {
    id: "butter-substitute",
    patterns: [
      /\b(substitute|replace|instead of)\b.*\bbutter\b/,
      /\bbutter\b.*\b(substitute|replace|instead)\b/,
    ],
    answer:
      "For baking, replace 1 cup butter with 1 cup margarine or ¾ cup neutral oil (oil makes cakes denser). For sautéing, use olive or sunflower oil. Do not use oil to replace butter in pastry or buttercream — the texture will not work.",
  },
  {
    id: "egg-substitute",
    patterns: [
      /\b(substitute|replace|instead of)\b.*\begg\b/,
      /\begg\b.*\b(substitute|replace|instead)\b/,
    ],
    answer:
      "For binding: 1 egg = 1 tablespoon ground flaxseed + 3 tablespoons water (rest 5 minutes). For moisture: 1 egg = ¼ cup applesauce or mashed banana. For structure in cakes: 1 egg = ¼ cup plain yoghurt. These swap well in cakes and muffins, not in meringues or custards.",
  },
  {
    id: "milk-substitute",
    patterns: [
      /\b(substitute|replace|instead of)\b.*\bmilk\b/,
      /\bmilk\b.*\b(substitute|replace|instead)\b/,
    ],
    answer:
      "Use an equal amount of plant milk for drinking, cereal and most baking. Soy milk works best in baking and coffee; oat milk is good in sauces; coconut milk is richer and changes the flavour. For buttermilk, add 1 tablespoon lemon juice or vinegar to 1 cup milk and rest 5 minutes.",
  },
  {
    id: "buttermilk-substitute",
    patterns: [
      /\bbuttermilk\b.*\b(substitute|replace|instead|make)\b/,
      /\b(substitute|replace|instead of)\b.*\bbuttermilk\b/,
    ],
    answer:
      "Make 1 cup buttermilk with 1 tablespoon lemon juice or white vinegar plus milk to the 1-cup mark; rest 5 minutes. Or use 1 cup plain yoghurt thinned with 2 tablespoons milk. Use it in pancakes, scones and soda bread.",
  },
  {
    id: "baking-powder-substitute",
    patterns: [/\bbaking powder\b.*\b(substitute|replace|instead|make)\b/],
    answer:
      "Make 1 teaspoon baking powder with ¼ teaspoon bicarbonate of soda plus ½ teaspoon cream of tartar (or ½ teaspoon lemon juice). Use it immediately — it starts reacting as soon as it gets wet.",
  },
  {
    id: "cornstarch-substitute",
    patterns: [/\b(cornstarch|corn flour)\b.*\b(substitute|replace|instead)\b/],
    answer:
      "Replace 1 tablespoon cornstarch with 2 tablespoons plain flour, or 1 tablespoon arrowroot. Flour needs a little more cooking and can taste raw; arrowroot is clearer in fruit sauces.",
  },
  {
    id: "soy-substitute",
    patterns: [/\bsoy sauce\b.*\b(substitute|replace|instead|gluten)\b/],
    answer:
      "Use tamari for a gluten-free swap, or coconut aminos for a soy-free, lower-salt option. For depth without soy, use 1 tablespoon Worcestershire sauce plus a pinch of salt (check allergens).",
  },
  {
    id: "sugar-substitute",
    patterns: [
      /\b(substitute|replace|instead of)\b.*\bsugar\b/,
      /\bsugar\b.*\b(substitute|replace|instead)\b/,
    ],
    answer:
      "Honey or syrup can replace sugar in many sauces, but reduce the liquid slightly and lower the oven by 10°C. For baking, keep the first attempt close to the original recipe; sugar does more than sweeten — it adds structure and browning.",
  },
  {
    id: "flour-substitute",
    patterns: [
      /\b(substitute|replace|instead of)\b.*\bflour\b/,
      /\bflour\b.*\b(substitute|replace|instead|gluten)\b/,
    ],
    answer:
      "For gluten-free baking, use a 1:1 gluten-free blend with xanthan gum rather than plain rice flour alone. For thickening sauces, 1 tablespoon cornstarch equals about 2 tablespoons flour. Coconut flour is not a 1:1 swap — it absorbs much more liquid.",
  },
  {
    id: "cake-flour",
    patterns: [/\bcake flour\b.*\b(substitute|replace|make)\b/],
    answer:
      "Make 1 cup cake flour by removing 2 tablespoons plain flour and adding 2 tablespoons cornstarch, then sifting twice. It gives a softer crumb in cakes and scones.",
  },
  {
    id: "self-raising-flour",
    patterns: [/\bself[- ]raising flour\b.*\b(substitute|replace|make)\b/],
    answer:
      "Make 1 cup self-raising flour with 1 cup plain flour, 1½ teaspoons baking powder and ¼ teaspoon salt. Whisk well before using.",
  },
  {
    id: "brown-sugar",
    patterns: [/\bbrown sugar\b.*\b(substitute|replace|make)\b/],
    answer:
      "Make brown sugar by mixing 1 cup white sugar with 1 tablespoon molasses (or treacle). Use it within a few weeks; it hardens faster than commercial brown sugar.",
  },
  {
    id: "lemon-substitute",
    patterns: [/\blemon juice\b.*\b(substitute|replace|instead)\b/],
    answer:
      "Use an equal amount of lime juice for most dishes. White vinegar works in a pinch but is sharper; use ¾ of the amount. Balsamic vinegar will colour the dish.",
  },
  {
    id: "garlic-substitute",
    patterns: [/\bgarlic\b.*\b(substitute|replace|instead)\b/],
    answer:
      "Use ⅛ teaspoon garlic powder for each clove, or ½ teaspoon garlic paste. Garlic scapes or wild garlic can replace fresh garlic in sautés, but add them later so they do not burn.",
  },
  {
    id: "onion-substitute",
    patterns: [/\bonion\b.*\b(substitute|replace|instead)\b/],
    answer:
      "Use shallots or leeks for a milder flavour, or 1 teaspoon onion powder per small onion. Spring onion whites work in quick sautés. Do not use onion powder in a recipe that depends on caramelised onion texture.",
  },
  {
    id: "fresh-herbs",
    patterns: [
      /\b(fresh herbs?|basil|parsley|coriander|cilantro)\b.*\b(substitute|replace|instead|dried)\b/,
    ],
    answer:
      "Use 1 teaspoon dried herbs for 1 tablespoon fresh. Add dried herbs early and fresh herbs at the end. Basil and coriander lose most of their flavour when dried, so use parsley or celery leaf as a closer swap.",
  },
  {
    id: "salt-fix",
    patterns: [/\b(too salty|oversalted|fix.*salt|reduce.*salt)\b/],
    answer:
      "Do not add more salt. Dilute with unsalted stock, cooked rice, potato or pasta; add acid (lemon or vinegar) and a little fat to balance; or serve with a plain starch. A raw potato does not magically remove salt — it only absorbs some liquid.",
  },
  {
    id: "spicy-fix",
    patterns: [/\b(too spicy|too hot|fix.*spicy|reduce.*heat)\b/],
    answer:
      "Add dairy (yoghurt, cream, milk), fat (butter or oil), acid (lime or vinegar) or a starchy base (rice, potato, bread). Sugar only masks heat briefly. Remove whole chillies before serving if you can.",
  },
  {
    id: "sour-fix",
    patterns: [/\b(too sour|too acidic|fix.*sour)\b/],
    answer:
      "Add a little sugar or honey, then fat or dairy to round it out. A pinch of salt can also soften sharpness. Add these in small amounts and taste after each addition.",
  },
  {
    id: "bitter-fix",
    patterns: [/\b(too bitter|fix.*bitter)\b/],
    answer:
      "Salt, fat and acid all reduce perceived bitterness. For burnt garlic or onions, remove the burnt pieces — the bitter taste will not cook out. For greens, blanch and refresh in cold water before finishing.",
  },
  {
    id: "dry-chicken",
    patterns: [/\b(dry chicken|chicken.*too dry|juicy chicken)\b/],
    answer:
      "Brine or salt the chicken 30 minutes ahead, cook to 74°C (165°F) and no further, and rest it 5 minutes. Dark meat is more forgiving than breast. Slice against the grain and add a pan sauce.",
    citations: [USDA],
  },
  {
    id: "soggy-rice",
    patterns: [/\b(soggy|mushy|wet)\b.*\brice\b/],
    answer:
      "Use less water next time and do not stir while it cooks. For already soggy rice, spread it on a tray and dry it in a low oven, or turn it into fried rice. Rinse long-grain rice until the water runs mostly clear.",
  },
  {
    id: "sticky-pasta",
    patterns: [/\bpasta\b.*\b(stick|sticky|clump)\b/],
    answer:
      "Use a large pot, plenty of water and stir during the first minute. Add a little of the cooking water to the sauce, not oil to the pot. Oil makes the sauce slide off.",
  },
  {
    id: "burnt-pot",
    patterns: [/\b(burnt|scorched)\b.*\b(pot|pan|stew|sauce)\b/],
    answer:
      "Do not scrape the burnt layer. Transfer the unburnt food to a clean pot immediately. If it tastes smoky, add acid and fat; if it tastes acrid, discard it. For the pot, simmer water and bicarbonate of soda, then scrape gently.",
  },
  {
    id: "cook-rice",
    patterns: [/\bhow (do|to)\b.*\bcook\b.*\brice\b/],
    answer:
      "Rinse long-grain rice, use 1 part rice to 1½–1¾ parts water, bring to a boil, cover and cook on the lowest heat for 15–18 minutes. Rest 10 minutes off the heat, then fluff with a fork. Do not stir while it cooks.",
  },
  {
    id: "cook-pasta",
    patterns: [/\bhow (do|to)\b.*\bcook\b.*\bpasta\b/],
    answer:
      "Boil plenty of well-salted water, add pasta and stir once. Cook to the packet time minus 1–2 minutes, taste, then finish in the sauce with a splash of pasta water.",
  },
  {
    id: "cook-quinoa",
    patterns: [/\bhow (do|to)\b.*\bcook\b.*\bquinoa\b/],
    answer:
      "Rinse quinoa, use 1 part quinoa to 2 parts water, bring to a boil, cover and simmer 15 minutes. Rest 5 minutes, then fluff. It is done when the germ ring separates and the centre is tender.",
  },
  {
    id: "cook-lentils",
    patterns: [/\bhow (do|to)\b.*\bcook\b.*\blentils\b/],
    answer:
      "Rinse lentils and simmer in 3 parts water to 1 part lentils. Red lentils take 15–20 minutes, green/brown 25–30, and du Puy 30–40. Add salt near the end so they stay tender.",
  },
  {
    id: "sear-meat",
    patterns: [/\bhow (do|to)\b.*\bsear\b.*\b(meat|steak|chicken)\b/],
    answer:
      "Dry the meat, season it, and heat a heavy pan until a drop of water sizzles and disappears. Add a little high-smoke-point oil, lay the meat away from you, and do not move it until it releases naturally. Sear in batches so the pan stays hot.",
  },
  {
    id: "rest-meat",
    patterns: [
      /\bwhy\b.*\brest\b.*\b(meat|steak|chicken)\b/,
      /\bhow long\b.*\brest\b.*\b(meat|steak)\b/,
    ],
    answer:
      "Resting lets juices redistribute instead of running onto the board. Rest steaks and chops 3–5 minutes, a whole chicken 10–15 minutes, and a large roast 15–20 minutes under foil.",
  },
  {
    id: "oven-temperature",
    patterns: [
      /\b(oven|bake)\b.*\b(180|200|220|350|400|425)\b/,
      /\bwhat temperature\b.*\b(oven|bake)\b/,
    ],
    answer:
      "Common oven settings: 160°C (320°F) for slow bakes, 180°C (350°F) for cakes and biscuits, 200°C (400°F) for roasting vegetables, 220°C (425°F) for crisp pastry and pizza. Fan ovens usually run 20°C hotter, so reduce the setting by 20°C.",
  },
  {
    id: "air-fryer",
    patterns: [/\bair fryer\b.*\b(temperature|time|how|convert)\b/],
    answer:
      "Air fryers cook faster than a fan oven. Start 10–20°C lower and check 20% earlier than the oven time. Do not overcrowd the basket; shake halfway. Use a thermometer for chicken and leftovers.",
    citations: [USDA],
  },
  {
    id: "slow-cooker",
    patterns: [/\bslow cooker\b.*\b(how|time|safe|convert)\b/],
    answer:
      "Brown meat first for flavour, keep the lid on, and cook on low for 6–8 hours or high for 3–4. Do not lift the lid often. Never cook dried kidney beans in a slow cooker without boiling them first for 10 minutes.",
    citations: [NHS],
  },
  {
    id: "cast-iron",
    patterns: [/\bcast iron\b.*\b(season|clean|rust|use)\b/],
    answer:
      "Scrub cast iron with hot water and a stiff brush (a little soap is fine), dry it immediately on the stove, and rub in a thin layer of oil. Avoid long soaking and harsh scouring. Re-season in a hot oven if it looks dull or rusty.",
  },
  {
    id: "sharp-knife",
    patterns: [/\b(knife|knives)\b.*\b(sharp|sharpen|hone)\b/],
    answer:
      "Hone a knife before each use to realign the edge; sharpen it a few times a year. A sharp knife is safer because it does not slip. Cut on a wooden or plastic board, never glass or stone.",
  },
  {
    id: "meal-prep",
    patterns: [/\bmeal prep\b.*\b(how|start|beginner|week)\b/],
    answer:
      "Start with 2 proteins, 2 grains or starches, and 3 vegetables. Cook once, cool quickly, and portion into shallow containers. Keep dressings and sauces separate. Label with the date and eat within 3–4 days, or freeze portions.",
    citations: [USDA],
  },
  {
    id: "freeze-soup",
    patterns: [/\bfreez(e|ing)\b.*\bsoup\b/],
    answer:
      "Cool soup within 2 hours, freeze in portions leaving 2 cm headspace, and use within 2–3 months. Potato and pasta soups can turn grainy; freeze the base and add pasta or potato when reheating. Reheat to a rolling boil.",
    citations: [USDA],
  },
  {
    id: "freeze-avocado",
    patterns: [/\bfreez(e|ing)\b.*\bavocado\b/],
    answer:
      "Freeze avocado halves or purée with lemon or lime juice. It thaws soft and is best for smoothies, sauces or guacamole, not slices. Press out air and use within 3 months.",
  },
  {
    id: "banana-ripen",
    patterns: [/\b(ripen|green)\b.*\bbananas?\b/, /\bbananas?\b.*\b(ripen|green)\b/],
    answer:
      "Put bananas in a paper bag with an apple or ripe banana to speed ripening. Keep them at room temperature and away from direct sun. Once ripe, refrigerate to slow further ripening; the skin will darken but the fruit stays good.",
  },
  {
    id: "tomato-storage",
    patterns: [/\b(tomato|tomatoes)\b.*\b(fridge|store|keep|ripe)\b/],
    answer:
      "Store tomatoes at room temperature, stem-side down, away from direct sun. Refrigeration dulls flavour and makes the texture mealy. Refrigerate only when very ripe and use within a day or two.",
  },
  {
    id: "herb-storage",
    patterns: [/\b(herbs?|parsley|basil|coriander|cilantro)\b.*\b(store|keep|fresh|wilt)\b/],
    answer:
      "Treat soft herbs like flowers: trim the stems, stand them in a little water, cover loosely and refrigerate. Basil prefers room temperature. Wrap hardy herbs in a damp paper towel inside a bag. Wash only before use.",
  },
  {
    id: "avocado-storage",
    patterns: [
      /\b(store|storage|keep|refrigerat\w*|fridge)\b.*\bavocados?\b/,
      /\bavocados?\b.*\b(store|storage|keep|refrigerat\w*|fridge)\b/,
    ],
    answer:
      "Store uncut avocados at room temperature until they give slightly when pressed near the stem. Once ripe, move them to the fridge for 2–3 days. For a cut avocado, leave the stone in, brush the flesh with lemon or lime juice, wrap tightly and refrigerate; use within a day.",
  },
  {
    id: "avocado-ripen",
    patterns: [/\b(ripen|unripe|hard)\b.*\bavocado\b/],
    answer:
      "Put a hard avocado in a paper bag with a banana or apple for 1–2 days. Check daily by pressing the stem end. Once ripe, refrigerate and use within 2–3 days.",
  },
  {
    id: "bread-storage",
    patterns: [/\b(bread)\b.*\b(store|keep|fresh|freeze|stale)\b/],
    answer:
      "Keep bread in a paper bag or bread box for 2–3 days. For longer storage, slice and freeze; toast from frozen. The fridge makes bread stale faster. Revive stale bread with a splash of water and a hot oven.",
  },
  {
    id: "coffee-storage",
    patterns: [/\bcoffee\b.*\b(store|keep|fresh|freeze)\b/],
    answer:
      "Store coffee in an airtight, opaque container at room temperature, away from light and heat. Buy in small amounts. Freeze only for long-term storage, in an airtight bag, and grind from frozen.",
  },
  {
    id: "food-allergy",
    patterns: [/\b(allergy|allergic|anaphylaxis)\b.*\b(cook|kitchen|safe|avoid)\b/],
    answer:
      "Treat every allergen as a serious risk. Use separate clean utensils, boards and pans; wash hands and surfaces; check every label including 'may contain'; and avoid frying in shared oil. If someone has had a severe reaction, follow their emergency plan and call emergency services.",
  },
  {
    id: "gluten-free",
    patterns: [/\bgluten[- ]free\b.*\b(flour|bread|bake|cook|replace)\b/],
    answer:
      "Use a certified gluten-free 1:1 flour blend for baking, not plain rice flour alone. Check sauces, stock cubes and soy sauce for hidden gluten. Keep separate boards, toasters and utensils to avoid cross-contact.",
  },
  {
    id: "dairy-free",
    patterns: [/\bdairy[- ]free\b.*\b(milk|butter|cream|cheese|replace)\b/],
    answer:
      "Use unsweetened soy or oat milk for cooking, coconut cream for richness, and dairy-free margarine for baking. Check labels for whey, casein and milk solids. Nutritional yeast adds a cheesy flavour to sauces.",
  },
  {
    id: "protein",
    patterns: [/\bhow much protein\b.*\b(day|meal|need|eat)\b/],
    answer:
      "A practical target is 20–30 g protein per main meal. Good sources: 100 g cooked chicken (about 30 g), 100 g fish (20–25 g), 2 eggs (12 g), 1 cup cooked lentils (18 g), 100 g Greek yoghurt (10 g). Needs vary with body size, activity and health — this is general guidance, not medical advice.",
  },
  {
    id: "calories",
    patterns: [/\bhow many calories\b.*\b(day|need|eat|lose|maintain)\b/],
    answer:
      "Calorie needs vary widely with age, size, activity and goals. A common starting range is 1,800–2,400 kcal per day for many adults, but treat any number as an estimate. For a personalised target, speak to a registered dietitian. MealMate nutrition values are estimates.",
  },
  {
    id: "fiber",
    patterns: [/\bhow much fiber|fibre\b.*\b(day|need|eat)\b/],
    answer:
      "Aim for about 25–30 g fibre a day from vegetables, fruit, beans, lentils and whole grains. Increase slowly and drink enough water to avoid bloating.",
  },
  {
    id: "sodium",
    patterns: [/\bhow much salt|sodium\b.*\b(day|need|eat)\b/],
    answer:
      "Aim for less than 5 g salt (about 2 g sodium) a day for adults. Most salt comes from bread, processed meat, stock cubes, sauces and snacks, not the salt shaker. Taste before adding more.",
  },
  {
    id: "food-poisoning",
    patterns: [/\b(food poisoning|foodborne|stomach|vomiting|diarrhoea)\b.*\b(after|from|eat)\b/],
    answer:
      "If you think you have food poisoning, drink fluids, rest and seek medical advice if symptoms are severe, last more than a few days, or you are pregnant, elderly, very young or immunocompromised. Do not prepare food for others while symptomatic.",
    citations: [NHS],
  },
  {
    id: "pap",
    patterns: [/\bhow (do|to)\b.*\b(cook|make)\b.*\bpap\b/],
    answer:
      "Bring water to a boil, add maize meal in a steady stream while whisking, then lower the heat and stir often for 15–20 minutes. Use about 1 cup maize meal to 3 cups water for a soft pap, or less water for a firmer pap. Season with salt and serve with milk, sugar or a savoury stew.",
  },
  {
    id: "chakalaka",
    patterns: [/\bwhat is\b.*\bchakalaka\b/, /\bhow (do|to)\b.*\b(cook|make)\b.*\bchakalaka\b/],
    answer:
      "Chakalaka is a South African vegetable relish of peppers, carrots, tomatoes, onion and chilli, often with baked beans. Sauté the vegetables until just tender, add curry powder and tomato, then fold in beans and season. It is served with pap, bread or a braai.",
  },
  {
    id: "bobotie",
    patterns: [/\bwhat is\b.*\bbobotie\b/, /\bhow (do|to)\b.*\b(cook|make)\b.*\bbobotie\b/],
    answer:
      "Bobotie is a South African spiced mince bake with curry powder, apricot jam, raisins and a savoury egg custard top. Brown the mince with onion and spice, add soaked bread and fruit, bake, then pour over the custard and finish until set. Serve with yellow rice.",
  },
  {
    id: "potjiekos",
    patterns: [/\bwhat is\b.*\bpotjiekos\b/, /\bhow (do|to)\b.*\b(cook|make)\b.*\bpotjiekos\b/],
    answer:
      "Potjiekos is a South African slow-cooked stew made in a cast-iron pot over coals. Brown the meat, layer vegetables on top, add stock and simmer gently without stirring. Cook until the meat is tender, then serve with rice or pap.",
  },
  {
    id: "biltong",
    patterns: [/\bwhat is\b.*\bbiltong\b/, /\bhow (do|to)\b.*\b(make|cook)\b.*\bbiltong\b/],
    answer:
      "Biltong is air-dried, spiced raw meat, usually beef or game. It is cured with salt, vinegar, coriander and pepper, then dried in a well-ventilated box for several days. Home curing carries a food-safety risk; use a tested recipe and keep the meat cool and ventilated.",
  },
  {
    id: "melktert",
    patterns: [/\bwhat is\b.*\bmelktert\b/, /\bhow (do|to)\b.*\b(make|cook)\b.*\bmelktert\b/],
    answer:
      "Melktert is a South African milk tart with a crisp pastry base and a smooth cinnamon-dusted milk custard. Cook the milk, sugar, flour and egg mixture until thick, pour into a blind-baked shell, chill and dust with cinnamon.",
  },
  {
    id: "bunny-chow",
    patterns: [/\bwhat is\b.*\bbunny chow\b/, /\bhow (do|to)\b.*\b(make|cook)\b.*\bbunny chow\b/],
    answer:
      "Bunny chow is a Durban street food: a hollowed-out half loaf of bread filled with curry, often chicken, lamb or beans. Serve it hot with the removed bread for dipping and extra chilli or sambals on the side.",
  },
  {
    id: "koeksister",
    patterns: [/\bwhat is\b.*\bkoeksister\b/, /\bhow (do|to)\b.*\b(make|cook)\b.*\bkoeksister\b/],
    answer:
      "Koeksisters are plaited South African doughnuts, fried until golden and soaked in cold sugar syrup so they stay crisp outside and syrupy inside. The dough is enriched and the syrup is usually flavoured with lemon and cinnamon.",
  },
  {
    id: "sosatie",
    patterns: [/\bwhat is\b.*\bsosatie\b/, /\bhow (do|to)\b.*\b(make|cook)\b.*\bsosatie\b/],
    answer:
      "Sosaties are South African skewers, usually lamb or chicken, marinated in curry, apricot, vinegar and spices, then grilled over coals. Thread with onion and dried apricots and baste gently so the fruit does not burn.",
  },
  {
    id: "leftover-chicken",
    patterns: [/\b(leftover chicken|cooked chicken)\b.*\b(use|recipe|meal|salad)\b/],
    answer:
      "Turn cooked chicken into sandwiches, wraps, fried rice, soup, pasta bake, quesadillas or a grain bowl. Keep it refrigerated and use within 3–4 days. Reheat to 74°C (165°F) or eat it cold in a freshly made salad.",
    citations: [USDA],
  },
  {
    id: "leftover-rice",
    patterns: [/\b(leftover rice|cooked rice)\b.*\b(use|recipe|meal|fry)\b/],
    answer:
      "Day-old rice is ideal for fried rice because it is drier. Use it within 1 day, keep it refrigerated, and reheat until steaming hot. Add eggs, vegetables and a sauce; do not leave it at room temperature.",
    citations: [NHS],
  },
  {
    id: "leftover-bread",
    patterns: [/\b(stale|leftover)\b.*\bbread\b.*\b(use|recipe|make)\b/],
    answer:
      "Turn stale bread into croutons, breadcrumbs, panzanella, bread pudding or French toast. For croutons, cube it, toss with oil and salt, and bake at 180°C for 10–12 minutes.",
  },
  {
    id: "overripe-bananas",
    patterns: [/\b(overripe|ripe|black)\b.*\bbananas?\b.*\b(use|recipe|make)\b/],
    answer:
      "Use very ripe bananas in banana bread, muffins, pancakes, smoothies or nice cream. Mash and freeze in 1-cup portions for later. The darker the skin, the sweeter the flesh.",
  },
  {
    id: "food-storage-order",
    patterns: [/\b(fridge|refrigerator)\b.*\b(order|organise|organize|shelf|raw meat)\b/],
    answer:
      "Store raw meat, poultry and fish on the bottom shelf in sealed containers so juices cannot drip. Keep ready-to-eat food above it. Put leftovers and dairy in the coldest part, and keep eggs in their carton, not the door.",
    citations: [FDA],
  },
  {
    id: "cooling-food",
    patterns: [/\b(cool|cooling)\b.*\b(food|leftovers|soup|stew)\b.*\b(fridge|fast|safe)\b/],
    answer:
      "Cool food quickly: divide it into shallow containers, leave it uncovered until steam stops, then cover and refrigerate within 2 hours. Do not put a large hot pot straight into the fridge — it warms the surrounding food.",
    citations: [USDA],
  },
  {
    id: "reheat-rice",
    patterns: [/\breheat\b.*\brice\b/],
    answer:
      "Reheat cooked rice until it is steaming hot all the way through, and eat it immediately. Do not reheat rice more than once. If it has been left out for more than 2 hours, discard it.",
    citations: [NHS],
  },
  {
    id: "reheat-chicken",
    patterns: [/\breheat\b.*\bchicken\b/],
    answer:
      "Reheat cooked chicken to 74°C (165°F) or until steaming hot throughout. Reheat only once, and do not leave it in the danger zone (5–60°C / 41–140°F) for more than 2 hours.",
    citations: [USDA],
  },
  {
    id: "danger-zone",
    patterns: [/\b(danger zone|room temperature)\b.*\b(food|safe|hours|leave)\b/],
    answer:
      "Bacteria multiply fastest between 5°C and 60°C (41–140°F). Do not leave perishable food out for more than 2 hours (1 hour if the room is above 32°C / 90°F). Keep hot food hot and cold food cold.",
    citations: [USDA],
  },
  {
    id: "oil-temperature",
    patterns: [/\b(oil|fry|frying)\b.*\b(temperature|temp|hot|smoke)\b/],
    answer:
      "Shallow-fry at 170–180°C (340–355°F). If you do not have a thermometer, a cube of bread should brown in about 30 seconds. Do not fill the pan more than one-third with oil, and never add water to hot oil.",
  },
  {
    id: "deep-fry-safety",
    patterns: [/\bdeep[- ]fr(y|ying|ied)\b.*\b(safe|oil|temperature|how)\b/],
    answer:
      "Use a stable high-smoke-point oil, dry the food before it goes in, and fry in small batches at 170–180°C. Keep a lid and a fire blanket nearby; never use water on an oil fire. Let the oil cool completely before moving it.",
  },
  {
    id: "blanch-vegetables",
    patterns: [/\bblanch\b.*\b(vegetables|greens|beans)\b/],
    answer:
      "Boil salted water, cook the vegetables for 1–3 minutes until bright and just tender, then transfer to ice water to stop cooking. Drain and dry well. Blanching is useful before freezing or finishing in a pan.",
  },
  {
    id: "roast-vegetables",
    patterns: [/\bhow (do|to)\b.*\broast\b.*\bvegetables\b/],
    answer:
      "Cut vegetables into similar-sized pieces, toss with oil and salt, and spread them in a single layer. Roast at 200°C (400°F) for 20–35 minutes, turning once. Do not crowd the tray — steam makes them soggy.",
  },
  {
    id: "caramelise-onions",
    patterns: [/\b(caramelise|caramelize)\b.*\bonions?\b/],
    answer:
      "Cook sliced onions in butter or oil over medium-low heat for 25–40 minutes, stirring occasionally. Add a pinch of salt early and a splash of water if they catch. Slow cooking is what makes them sweet; high heat only browns the edges.",
  },
  {
    id: "deglaze-pan",
    patterns: [/\bdeglaze\b.*\b(pan|sauce)\b/],
    answer:
      "After searing meat, pour off excess fat, keep the browned bits, and add wine, stock, vinegar or water while the pan is hot. Scrape the base and simmer until the liquid reduces. Finish with butter for a glossy sauce.",
  },
  {
    id: "emulsion",
    patterns: [/\b(emulsion|sauce)\b.*\b(split|broken|separate)\b/],
    answer:
      "Take the pan off the heat. Whisk a teaspoon of cold water or cream into the broken sauce, then drizzle the fat back in slowly while whisking. For mayonnaise, start with a fresh yolk and whisk the broken mixture in drop by drop.",
  },
  {
    id: "bread-dough",
    patterns: [/\bbread dough\b.*\b(rise|proof|knead|sticky)\b/],
    answer:
      "Knead until smooth and elastic, then let it rise until doubled in a warm place (about 24–27°C). If it is sticky, add flour one tablespoon at a time; if it is stiff, add water one teaspoon at a time. Do not rush the rise.",
  },
  {
    id: "yeast",
    patterns: [/\byeast\b.*\b(activate|proof|dead|rise|temperature)\b/],
    answer:
      "Use water at 35–40°C (95–104°F) for active dry yeast. Add a pinch of sugar, wait 5–10 minutes, and look for foam. If nothing happens, the yeast is dead. Instant yeast can be mixed straight into the dry ingredients.",
  },
  {
    id: "baking-soda",
    patterns: [/\bbaking soda\b.*\b(baking powder|substitute|replace|too much)\b/],
    answer:
      "Baking soda is about 3–4 times stronger than baking powder and needs acid to activate. Do not swap them 1:1. Too much baking soda leaves a soapy taste and yellow crumb.",
  },
  {
    id: "cake-dense",
    patterns: [/\bcake\b.*\b(dense|heavy|dry|not rise|sunk)\b/],
    answer:
      "Measure flour by weight or spoon-and-level, cream butter and sugar properly, and do not overmix after adding flour. Open the oven only after the cake has set. A sunken centre usually means too much liquid, underbaking or a sudden temperature drop.",
  },
  {
    id: "cookies-spread",
    patterns: [/\bcookies?\b.*\b(spread|flat|thin)\b/],
    answer:
      "Chill the dough 30 minutes, use cool baking sheets, and measure flour accurately. More sugar or warm butter makes cookies spread more. Bake one tray at a time in the centre of the oven.",
  },
  {
    id: "pastry-soggy",
    patterns: [/\bpastry\b.*\b(soggy|wet|bottom)\b/],
    answer:
      "Blind-bake the base, brush it with egg white or a little jam, and keep wet fillings from touching the pastry. Bake on a preheated tray and do not skip the resting time in the fridge.",
  },
  {
    id: "steak-doneness",
    patterns: [/\b(steak|beef)\b.*\b(rare|medium rare|medium well|well done|doneness)\b/],
    answer:
      "Use a thermometer: rare 49–52°C (120–125°F), medium rare 54–57°C (130–135°F), medium 60–63°C (140–145°F), medium well 65–68°C (150–155°F), well done 71°C+ (160°F+). Rest 3–5 minutes. Whole cuts are safe at 63°C after resting; mince must reach 71°C.",
    citations: [USDA],
  },
  {
    id: "fish-skin",
    patterns: [/\bfish\b.*\b(skin|crispy|stick|pan)\b/],
    answer:
      "Dry the skin thoroughly, score it, and season it. Heat a non-stick or well-seasoned pan with a little oil, lay the fish skin-side down, and press gently for the first 20 seconds. Cook 70% of the way on the skin, then flip briefly.",
  },
  {
    id: "pancakes",
    patterns: [/\bpancakes?\b.*\b(fluffy|rise|thick|how)\b/],
    answer:
      "Do not overmix the batter — lumps are fine. Let it rest 10 minutes, cook on a medium-hot pan, and flip once when bubbles appear and the edges look set. Overmixing develops gluten and makes pancakes tough.",
  },
  {
    id: "smoothie",
    patterns: [/\bsmoothie\b.*\b(thick|healthy|how|make)\b/],
    answer:
      "Use frozen fruit, a scoop of yoghurt or protein, and just enough liquid to blend. Add greens in small amounts and taste. For a thicker smoothie, use less liquid or add frozen banana or ice.",
  },
  {
    id: "salad-wilt",
    patterns: [/\bsalad\b.*\b(wilt|soggy|fresh|crisp)\b/],
    answer:
      "Wash and dry leaves thoroughly, keep them cold, and dress just before serving. Add salt and acid at the last minute. Store delicate leaves in a container with a paper towel.",
  },
  {
    id: "avocado-brown",
    patterns: [/\bavocado\b.*\b(brown|oxidise|oxidize|keep)\b/],
    answer:
      "Lemon or lime juice slows browning, and pressing plastic wrap directly onto the surface limits air. Browned avocado is safe but tastes less fresh. Cut avocado should be eaten within a day.",
  },
  {
    id: "honey-crystallised",
    patterns: [/\bhoney\b.*\b(crystallis|crystalliz|hard|runny)\b/],
    answer:
      "Crystallised honey is safe. Stand the jar in warm water (not boiling) until it loosens, or microwave in short bursts. Do not feed honey to children under 12 months.",
  },
  {
    id: "salt-types",
    patterns: [/\b(salt|table salt|sea salt|kosher salt)\b.*\b(difference|substitute|replace)\b/],
    answer:
      "Table salt has fine grains and dissolves quickly; kosher and sea salt have larger flakes, so 1 teaspoon weighs less. Season by taste, not by volume, when swapping. Iodised table salt is a useful iodine source.",
  },
  {
    id: "olive-oil",
    patterns: [/\bolive oil\b.*\b(smoke|heat|fry|use|extra virgin)\b/],
    answer:
      "Extra-virgin olive oil is fine for everyday sautéing and roasting; it smokes around 190–210°C. Use it raw for dressings and lower-heat cooking. For deep-frying, use a refined oil with a higher smoke point.",
  },
  {
    id: "food-thermometer",
    patterns: [/\b(food thermometer|thermometer)\b.*\b(use|clean|calibrate|accurate)\b/],
    answer:
      "Insert the probe into the thickest part, avoiding bone and fat. Clean and sanitise it between readings. Check calibration in ice water (0°C / 32°F) and adjust if needed.",
    citations: [USDA],
  },
  {
    id: "cast-iron-rust",
    patterns: [/\bcast iron\b.*\brust\b/],
    answer:
      "Scrub rust off with steel wool, wash and dry immediately, then rub with a thin layer of oil and heat until it darkens. Repeat if needed. Prevent rust by drying on the stove after every wash.",
  },
  {
    id: "microwave-reheat",
    patterns: [/\bmicrowave\b.*\b(reheat|safe|uneven|cover)\b/],
    answer:
      "Cover food loosely, stir halfway, and let it stand 1–2 minutes so heat evens out. Reheat to 74°C (165°F). Do not microwave food in metal or in containers not marked microwave-safe.",
    citations: [USDA],
  },
  {
    id: "bbq-temperature",
    patterns: [/\b(braai|barbecue|bbq|grill)\b.*\b(temperature|safe|chicken|meat)\b/],
    answer:
      "For a braai or barbecue, cook chicken to 74°C (165°F), mince to 71°C (160°F), and whole cuts to 63°C (145°F) with a 3-minute rest. Keep raw and cooked meat separate, and do not baste with marinade that touched raw meat unless it is boiled first.",
    citations: [USDA],
  },
  {
    id: "potjie-temperature",
    patterns: [/\bpotjie\b.*\b(temperature|safe|how long|cook)\b/],
    answer:
      "Cook potjiekos gently over medium coals, not a roaring fire. Brown the meat first, layer vegetables on top, and simmer until the meat is tender and reaches a safe internal temperature (chicken 74°C, beef/pork 63°C with rest, mince 71°C). Do not stir once layered.",
    citations: [USDA],
  },
  {
    id: "refreezing-chicken",
    patterns: [
      /\b(refreez\w*|re-freez\w*|freeze again)\b.*\b(chicken|meat|fish|food)\b/,
      /\b(chicken|meat|fish|food)\b.*\b(refreez\w*|re-freez\w*|freeze again)\b/,
    ],
    answer:
      "You can refreeze raw chicken or meat if it was thawed in the fridge and is still cold (5°C / 41°F or below). Do not refreeze food that was thawed on the counter, in warm water or in a broken fridge. If you are unsure, cook it first and then freeze the cooked dish. Refreezing can dry the texture, so use it in a sauce or stew.",
    citations: [USDA],
  },
  {
    id: "chicken-spoilage",
    patterns: [
      /\b(chicken|meat)\b.*\b(bad|spoiled|spoilt|off|smell|slimy|safe to eat)\b/,
      /\bhow (do|can) i tell\b.*\b(chicken|meat)\b.*\b(bad|off|fresh)\b/,
    ],
    answer:
      "Do not rely on smell alone. Raw chicken should look pale pink, feel moist but not sticky, and have no sour or ammonia smell. Slimy texture, grey-green colour or a strong smell means throw it out. Keep raw chicken at 4°C or colder and cook it to 74°C (165°F).",
    citations: [USDA, NHS],
  },
  {
    id: "cooked-chicken-fridge",
    patterns: [/\bhow long\b.*\b(cooked chicken|roast chicken|chicken)\b.*\b(fridge|keep|store)\b/],
    answer:
      "Cooked chicken keeps 3–4 days in the fridge at 4°C or colder. Cool it within 2 hours, store it covered, and reheat to 74°C (165°F). Do not reheat it more than once. Freeze leftovers within 2 days if you will not finish them.",
    citations: [USDA],
  },
  {
    id: "frozen-rice",
    patterns: [
      /\b(freeze|freezing)\b.*\b(cooked rice|rice)\b/,
      /\b(cooked rice|rice)\b.*\b(freeze|freezer)\b/,
    ],
    answer:
      "Freeze cooked rice within 1 hour of cooking, in shallow portions. It keeps 1 month at -18°C. Reheat from frozen until steaming hot all the way through (74°C / 165°F) and do not reheat it twice. Do not thaw rice on the counter.",
    citations: [NHS],
  },
  {
    id: "herb-storage",
    patterns: [/\b(herbs?|parsley|basil|coriander|cilantro|mint)\b.*\b(store|keep|fresh|wilt)\b/],
    answer:
      "Soft herbs like basil, coriander and parsley: trim the stems, stand them in a glass of water, cover loosely and refrigerate (basil prefers room temperature). Hardy herbs like rosemary and thyme: wrap in a damp paper towel and refrigerate. Wash only before use; wet leaves rot faster.",
  },
  {
    id: "lettuce-crisp",
    patterns: [/\b(lettuce|salad leaves|greens)\b.*\b(crisp|wilt|fresh|store|keep)\b/],
    answer:
      "Wash and dry lettuce thoroughly, wrap it in paper towel and store it in a sealed container in the crisper drawer. Remove damaged leaves. To revive wilted leaves, soak them in ice water for 10–15 minutes, then dry well.",
  },
  {
    id: "banana-ripening",
    patterns: [/\bbananas?\b.*\b(ripen|green|ripe|fast|slow)\b/],
    answer:
      "To ripen bananas faster, keep them in a paper bag at room temperature with an apple or a ripe banana. To slow ripening, separate them and refrigerate once ripe; the skin darkens but the fruit stays firm for a few days.",
  },
  {
    id: "avocado-ripening",
    patterns: [/\bavocados?\b.*\b(ripen|ripe|hard|fast|soft)\b/],
    answer:
      "Put hard avocados in a paper bag with a banana or apple for 1–3 days at room temperature. Press gently near the stem — it should give slightly. Once ripe, refrigerate and use within 2–3 days.",
  },
  {
    id: "steak-doneness",
    patterns: [
      /\b(steak|beef fillet)\b.*\b(rare|medium rare|medium|well done|doneness|how long)\b/,
    ],
    answer:
      "Use a thermometer: rare 49–52°C, medium rare 54–57°C, medium 60–63°C, medium well 65–68°C, well done 71°C+. Rest 3–5 minutes before slicing. For a 2 cm steak, sear 2–3 minutes per side for medium rare, then rest. Whole beef is safe at 63°C after a 3-minute rest.",
    citations: [USDA],
  },
  {
    id: "crispy-roast-potatoes",
    patterns: [
      /\b(roast potatoes|potatoes)\b.*\b(crispy|crisp|golden|oven)\b/,
      /\b(crispy|crisp|golden)\b.*\b(roast potatoes|potatoes)\b/,
    ],
    answer:
      "Parboil peeled potatoes for 8–10 minutes with a pinch of bicarbonate of soda, drain and rough up the edges. Toss with oil and salt, spread in a single layer on a hot tray, and roast at 220°C for 25–35 minutes, turning once. Do not overcrowd the tray.",
  },
  {
    id: "pasta-sticking",
    patterns: [/\bpasta\b.*\b(stick|sticking|clump|together)\b/],
    answer:
      "Use a large pot with plenty of boiling water, stir in the first minute, and do not add oil — it makes sauce slide off. Reserve pasta water and toss the drained pasta with sauce immediately. Cooked pasta clumps when it is under-watered or left to sit dry.",
  },
  {
    id: "couscous-fluffy",
    patterns: [/\bcouscous\b.*\b(fluffy|cook|water|ratio|sticky)\b/],
    answer:
      "Use equal volumes of couscous and boiling water or stock (1 cup each). Add a pinch of salt and a little oil, cover and stand 5 minutes, then fluff with a fork. Do not stir while it steams or it turns sticky.",
  },
  {
    id: "food-too-salty",
    patterns: [/\b(too salty|oversalted|over-salted|fix salty)\b/],
    answer:
      "Do not add more salt. Dilute with unsalted stock, water, cream or cooked rice/potato, or add acid (lemon juice or vinegar) and a little sweetness to balance. For a finished dish, serve it with unsalted rice, bread or yoghurt rather than trying to remove the salt.",
  },
];

export function answerMmiFaq(message: string): MmiFaqAnswer | null {
  const text = message.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (!text) return null;
  for (const entry of FAQ) {
    if (entry.patterns.some((pattern) => pattern.test(text))) {
      return {
        id: entry.id,
        reply: entry.answer,
        citations: entry.citations ?? [],
        confidence: 0.9,
      };
    }
  }
  return null;
}

export function listMmiFaqEntries(): ReadonlyArray<Pick<MmiFaqEntry, "id" | "patterns">> {
  return FAQ.map(({ id, patterns }) => ({ id, patterns }));
}

export function listMmiFaqDocuments(): ReadonlyArray<
  Pick<MmiFaqEntry, "id" | "answer" | "citations">
> {
  return FAQ.map(({ id, answer, citations }) => ({ id, answer, citations }));
}
