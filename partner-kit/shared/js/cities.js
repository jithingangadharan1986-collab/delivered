// The cities the demo network covers, with approximate road distances in kilometres.
export const CITIES = ["Bengaluru", "Chennai", "Coimbatore", "Hosur", "Hyderabad", "Kochi", "Mumbai", "Pune"];

const KM = {
  "Bengaluru|Chennai": 350, "Bengaluru|Coimbatore": 365, "Bengaluru|Hosur": 40, "Bengaluru|Hyderabad": 570,
  "Bengaluru|Kochi": 550, "Bengaluru|Mumbai": 985, "Bengaluru|Pune": 840,
  "Chennai|Coimbatore": 505, "Chennai|Hosur": 310, "Chennai|Hyderabad": 630, "Chennai|Kochi": 690,
  "Chennai|Mumbai": 1335, "Chennai|Pune": 1190,
  "Coimbatore|Hosur": 330, "Coimbatore|Hyderabad": 910, "Coimbatore|Kochi": 190, "Coimbatore|Mumbai": 1250, "Coimbatore|Pune": 1110,
  "Hosur|Hyderabad": 610, "Hosur|Kochi": 510, "Hosur|Mumbai": 1025, "Hosur|Pune": 880,
  "Hyderabad|Kochi": 1100, "Hyderabad|Mumbai": 710, "Hyderabad|Pune": 560,
  "Kochi|Mumbai": 1385, "Kochi|Pune": 1240, "Mumbai|Pune": 150,
};

/** Road distance between two of the cities, or 0 when the pair is not covered. */
export function kmBetween(a, b) {
  return KM[[a, b].sort().join("|")] || 0;
}
