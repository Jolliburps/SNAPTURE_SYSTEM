export const BATCH_INSPECTION:Record<string,{question:string;exclude:string}>={
  paper:{question:'How many sheets are clean, dry, and in good condition?',exclude:'stained, wet, or damaged sheets'},
  cardboard:{question:'How many pieces of cardboard are clean, dry, and sturdy?',exclude:'stained, wet, or crushed cardboard'},
  pete_bottles:{question:'How many PET bottles are clean, empty, and intact?',exclude:'stained, cracked, or leaking PET bottles'},
  hdpe_containers:{question:'How many HDPE containers are clean, empty, and intact?',exclude:'stained, cracked, or leaking HDPE containers'},
  fabric_scraps:{question:'How many pieces of fabric are clean, dry, and in good condition?',exclude:'stained, wet, or badly torn fabric'},
  dry_untreated_wood_scraps:{question:'How many pieces of untreated wood are clean, dry, and solid?',exclude:'stained, split, or damaged wood'},
  coconut_shells:{question:'How many coconut shells are clean, dry, and intact?',exclude:'stained, cracked, or chipped shells'},
};
