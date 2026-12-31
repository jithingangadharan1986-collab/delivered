// What Delivered carries. The page's list, the description check and the agents all use
// this one list. Partners apply their own rules on top.
export const CARRY = ["Auto parts", "Books and stationery", "Building materials", "Electronics", "Furniture", "Home appliances", "Machine parts", "Packaged food", "Plastic goods", "Textiles and garments"];

export const REFUSE = [
  { name: "Alcohol", why: "Needs a separate permit from each state.", words: /alcohol|liquor|\bwine|\bbeer|whisky|\brum\b/i },
  { name: "Chemicals and acids", why: "Hazardous. Needs a specially equipped truck and a trained driver.", words: /chemicals?|\bacids?\b|pesticides?|solvents?|thinner/i },
  { name: "Firecrackers and explosives", why: "Needs a vehicle licensed for explosives.", words: /fire\s?crackers?|\bcrackers\b|fireworks?|explosives?|dynamite/i },
  { name: "Fuel", why: "Flammable. Needs a licensed tanker.", words: /petrol|diesel|kerosene/i },
  { name: "Gas cylinders", why: "Pressurised. Needs an approved carrier.", words: /gas cylinders?|\blpg\b/i },
  { name: "Gold and jewellery", why: "Needs a secure, insured carrier.", words: /jewell?e?r?y|\bgold\b|diamonds?/i },
  { name: "Live animals", why: "Needs a vehicle and care our partners do not offer.", words: /live animals?|livestock|cattle|\bgoats?\b|\bcows?\b|poultry/i },
  { name: "Weapons and ammunition", why: "Needs a licence we do not hold.", words: /weapons?|ammunition|\bguns?\b|rifles?/i },
];

/** The clear cases the page can refuse at once. The agent judges everything else. */
export function clearlyRefused(text) {
  return REFUSE.find((item) => item.words.test(text)) || null;
}
