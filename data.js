// Données de l'app : nettoyage de ce qui arrive de l'extérieur, fusion et purge.
// Sans accès au DOM, pour pouvoir être testé (tests/data.test.js).
(function(root){
const KINDS=["lists","items","meals","recipes","aisles","stores","habits","foods","combos"]; // combos : associations ajoutées à la main (« Pâtes, Œufs »)
const ID=/^[\w-]{1,64}$/, okId=id=>typeof id==="string"&&ID.test(id)&&id!=="__proto__";
const str=(v,n)=>typeof v==="string"?v.slice(0,n):"";
const int=(v,min,max,def)=>Math.max(min,Math.min(max,parseInt(v,10)||def));
const DAY=864e5;
const TOMBSTONE_TTL=60*DAY;  // éléments supprimés : oubliés après 60 jours
const MEAL_TTL=180*DAY;      // repas : gardés 6 mois
const HABIT_TTL=730*DAY;     // habitude oubliée après 24 mois sans être suivie

// Saison d'une recette : "all" (toute l'année), "ete" (pas de novembre à mars), "hiver" (pas de mai à septembre).
const SEASONS=["all","ete","hiver","dec"]; // dec : Noël et galette, du 1er décembre au 31 janvier
// Expressions entières (sans accents), au singulier ; le pluriel en s/x est accepté.
const SEASON_WORDS={
  dec:["galette des rois","galette frangipane","buche","chapon"],
  hiver:["tartiflette","croziflette","raclette","fondue","pierrade","pot au feu","choucroute","potee","soupe","veloute","potage",
         "blanquette","bourguignon","daube","cassoulet","parmentier","aligot","carbonade","garbure","mont d or","vin chaud"],
  ete:["salade","gaspacho","gazpacho","taboule","barbecue","bbq","brochette","melon","carpaccio","ceviche","poke","pan bagnat",
       "tomate mozzarella","sorbet"],
};
const plain=s=>String(s||"").toLowerCase().replace(/œ/g,"oe").replace(/æ/g,"ae").normalize("NFD").replace(/[\u0300-\u036f]/g,""); // « bœuf » = « boeuf »
const words=s=>" "+plain(s).replace(/[^a-z0-9]+/g," ").trim()+" ";
// Ingrédients « placard » (toujours à la maison) : pas achetés d'office, mis « à vérifier » dans la liste.
// Les classiques par défaut ; chaque ingrédient se marque ou se démarque (🏠) dans la fiche recette, pour toutes les recettes.
const PANTRY_WORDS=[
  // poivres et sel
  "sel","fleur de sel","gros sel","poivre","poivre noir","poivre blanc","poivre 5 baie",
  // épices en poudre
  "paprika","paprika fume","cumin","curry","curcuma","gingembre en poudre","cannelle","muscade","noix de muscade","piment d espelette",
  "piment de cayenne","cayenne","ras el hanout","colombo","quatre epice","coriandre en poudre","safran","ail en poudre","oignon en poudre","epice",
  // herbes séchées (basilic, persil, ciboulette, menthe : seulement séchés, les bouquets frais s'achètent)
  "herbes de provence","thym","laurier","origan","romarin","estragon","aneth seche","sauge",
  "basilic seche","persil seche","ciboulette sechee","menthe sechee",
  // graines et entiers
  "clou de girofle","girofle","anis etoile","badiane","cardamome","graine de sesame","sesame","graine de fenouil","fenouil moulu","fenouil en poudre","baie de genievre","genievre",
  // mélanges et aides
  "bouillon cube","cube de bouillon","bouillon","fond de veau","sauce soja","moutarde","vinaigre","huile","farine","sucre","levure","maizena","bicarbonate","chapelure","beurre","arome","amande amere","extrait de vanille","sucre vanille","miel",
  // ail et pots du placard (ajoutés le 2026-11-01)
  "ail","cornichon","mayonnaise","ketchup","tabasco","worcestershire","nuoc mam"]; // jus de citron, câpres, olives, concentré de tomate, pesto, harissa : achetés
const pantryKey=name=>root.Rayons?root.Rayons.keyOf(name):plain(name);
function isPantry(S,name){
  const r=(S.stores||{})[pantryKey(name)];
  if(r&&!r.deleted&&r.pantry!=null)return r.pantry;
  const n=words(name);return PANTRY_WORDS.some(p=>new RegExp(" "+p.replace(/ /g,"[sx]? ")+"[sx]? ").test(n));
}
// Desserts (gâteaux, tartes sucrées…) : ce ne sont pas des repas, jamais proposés par 💡.
// Deviné d'après le nom, modifiable dans la fiche de la recette (Type : Plat / Dessert).
const DESSERT_WORDS=["gateau","sable","cheesecake","cake","crumble","brownie","cookie","muffin","cupcake","clafoutis","fondant","moelleux","mousse au chocolat",
  "tiramisu","cheesecake","flan","madeleine","financier","charlotte","quatre quart","biscuit","gaufre","panna cotta","creme brulee","creme dessert",
  "riz au lait","compote","tarte aux pomme","tarte au citron","tarte tatin","tarte aux fraise","tarte au chocolat","far breton","kouign amann",
  "eclair","chou a la creme","profiterole","meringue","macaron","glace","sorbet","dessert","entremet","buche","galette des rois","beignet","banana bread"];
// … sauf si le nom dit que c'est salé (« crumble de légumes », « cake au chèvre », « tarte au thon »)
const SAVORY_WORDS=["legume","chevre","fromage","sale","tomate","courgette","aubergine","poivron","poireau","epinard","champignon","oignon",
  "poulet","jambon","lardon","saumon","thon","poisson","viande","boeuf","porc","chorizo","feta","mozzarella","parmesan","reblochon","olive"];
const hasWord=(n,list)=>list.some(p=>new RegExp(" "+p.replace(/ /g,"[sx]? ")+"[sx]? ").test(n));
const guessDessert=name=>{const n=words(name);return hasWord(n,DESSERT_WORDS)&&!hasWord(n,SAVORY_WORDS)};
const recipeDessert=r=>!!r&&(r.dessert===true||(r.dessert!==false&&guessDessert(r.name||"")));
function guessSeason(name){
  const n=words(name);
  for(const [s,list] of Object.entries(SEASON_WORDS))
    for(const p of list)if(new RegExp(" "+p.replace(/ /g,"[sx]? ")+"[sx]? ").test(n))return s;
  return "all";
}
const recipeSeason=r=>{const g=guessSeason(r&&r.name);return g==="dec"&&(!r.season||r.season==="all")?"dec":(r&&r.season)||g};
const inSeason=(season,month)=>season==="ete"?!(month>=11||month<=3):season==="hiver"?!(month>=5&&month<=9):season==="dec"?month===12||month===1:true;

// Types de plats (pour les habitudes), reconnus dans le nom : l'expression la plus à gauche l'emporte
// (« Salade de pâtes » → salade, « Gratin de pâtes » → gratin).
const RARE_TYPES={burger:14}; // types espacés d'au moins N jours (junk food : une fois toutes les 2 semaines)
const TYPES=[
  {id:"pates",dish:"Pâtes",label:"Pâtes",icon:"🍝",words:["pate","spaghetti","tagliatelle","penne","fusilli","macaroni","coquillette","carbonara","bolognaise",
    "lasagne","ravioli","gnocchi","linguine","farfalle","tortellini","cannelloni","pesto","pasta","rigatoni","orecchiette","conchiglie","pappardelle"]},
  {id:"soupe",dish:"Soupe",label:"Soupe",icon:"🍲",words:["soupe","veloute","potage","minestrone","gaspacho","gazpacho","bouillon","garbure"]},
  // « Plat plaisir » (ex-junk food) regroupe burgers, hot-dogs, pizzas, croques, fajitas, friterie… (id gardé « burger » pour les habitudes existantes)
  {id:"burger",dish:"Junk food",label:"Junk food",icon:"🍔",words:["plat gourmand","plat plaisir","burger","hamburger","cheeseburger","hot dog","hotdog","pizza","croque monsieur","croque madame","croque","fajita","friterie","fast food","kebab","tacos","quesadilla","junk food","raclette","fondue savoyarde","fondue bourguignonne","burrito","nachos","nugget","tapas","chicken wing","wing","chili cheese","mcdo","mc do","mcdonald"]},
  {id:"salade",dish:"Salade",label:"Salade",icon:"🥗",words:["salade","taboule","poke"]},
  {id:"poisson",dish:"Poisson",label:"Poisson",icon:"🐟",words:["poisson","saumon","cabillaud","colin","truite","dorade","merlu","lieu","sole","crevette","moule","fruits de mer"]},
  {id:"gratin",dish:"Gratin",label:"Gratin",icon:"🧀",words:["gratin","parmentier","moussaka"]},
  {id:"quiche",dish:"Quiche",label:"Quiche / tarte",icon:"🥧",words:["quiche","tarte","tourte","flammekueche"]},
  {id:"raclette",dish:"Raclette",label:"Raclette / fondue",icon:"🫕",words:["raclette","fondue","tartiflette","croziflette","pierrade"]},
  {id:"riz",dish:"Riz",label:"Riz / curry",icon:"🍛",words:["riz","risotto","curry","paella","biryani","chili"]},
];
const TYPE_IDS=TYPES.map(t=>t.id);
// Plats plaisir : la liste de départ (ci-dessus) se modifie dans Réglages → Habitudes (mots ajoutés ou retirés, dans S.combos)
let PLAISIR_ADD=[],PLAISIR_OFF=new Set();
const plaisirWord=t=>words(t).trim().replace(/s$/,"");
function setPlaisir(S){const cs=Object.values((S&&S.combos)||{}).filter(c=>c&&!c.deleted&&c.kind==="plaisir");
  PLAISIR_ADD=cs.filter(c=>!c.off).map(c=>plaisirWord(c.text)).filter(Boolean);PLAISIR_OFF=new Set(cs.filter(c=>c.off).map(c=>plaisirWord(c.text)))}
const wordsOfType=t=>t.id==="burger"?[...t.words.filter(w=>!PLAISIR_OFF.has(plaisirWord(w))),...PLAISIR_ADD]:t.words;
function plaisirList(S){setPlaisir(S);const T=TYPES.find(t=>t.id==="burger"),cs=Object.values((S&&S.combos)||{}).filter(c=>c&&!c.deleted&&c.kind==="plaisir"&&!c.off);
  return [...T.words.filter(w=>w!=="plat gourmand"&&w!=="plat plaisir"&&!PLAISIR_OFF.has(plaisirWord(w))).map(w=>({word:w,def:true})),...cs.map(c=>({word:c.text,id:c.id}))]}
function typeOf(name){
  const n=words(name);let best=null,at=Infinity;
  for(const t of TYPES)for(const w of wordsOfType(t)){const m=n.match(new RegExp(" "+w.replace(/ /g,"[sx]? ")+"[sx]? "));if(m&&m.index<at){at=m.index;best=t.id}}
  // gratin de penne, de macaronis, saumon aux pâtes… : ce sont des pâtes (habitude « pâtes », variété des menus)
  if((best==="gratin"||best==="poisson")&&TYPES.find(t=>t.id==="pates").words.some(w=>new RegExp(" "+w.replace(/ /g,"[sx]? ")+"[sx]? ").test(n)))return "pates";
  return best;
}
// 2e plat appris : parmi les 3 dernières fois où ce plat (ou ce type de plat) a été mangé, au moins 2 avaient
// un 2e plat → on en prévoit un, avec le nombre de personnes de la dernière fois. Sinon null.
function companionFor(S,name,today){
  const t=typeOf(name),same=x=>t?typeOf(x)===t:plain(x).trim()===plain(name).trim(),past=[];
  for(const [k,m] of Object.entries(S.meals||{})){
    if(m.deleted||!m.text||/\d$/.test(k)||k.slice(0,10)>=today||!same(m.text))continue;
    const s=(S.meals||{})[k+"2"];past.push({d:k.slice(0,10),n:s&&!s.deleted&&s.text?s.servings||1:0});
  }
  const last3=past.sort((a,b)=>b.d.localeCompare(a.d)).slice(0,3),withSide=last3.filter(x=>x.n);
  if(withSide.length>=2)return{n:withSide[0].n};
  return t==="soupe"?{n:1}:null; // une soupe est toujours proposée avec un 2e plat
}
// Aliments de base : portion par personne (q, en g ou en unités), rayon/magasin par défaut.
// kind "g" : grammes ; "n" : à l'unité ; "box" : légumes en boîte (petite 1 pers., moyenne 2, grande 4) ; "text" : ligne fixe.
const FOODS=[
  {id:"viande",icon:"🥩",cat:"prot",label:"Pièce de bœuf",words:["piece de boeuf","viande rouge","viande","steak","boeuf","bavette","entrecote","roti de boeuf"],kind:"g",q:150,store:"boucherie"},
  {id:"hache",icon:"🥩",cat:"prot",label:"Steak haché",words:["steak hache","viande hachee","hache"],kind:"n",q:1,store:"boucherie"},
  {id:"poulet",icon:"🍗",cat:"prot",label:"Poulet",self:"morceaux de poulet",words:["poulet","blanc de poulet","morceau de poulet"],kind:"g",q:150,store:"boucherie",
    syn0:"poulet entier, poulet rôti, escalopes de poulet, cuisses de poulet, pilons de poulet", // autres noms d'office, chacun sa quantité
    synq0:{"poulet entier":{kind:"n",q:0.25},"poulet rôti":{kind:"n",q:0.25},"escalopes de poulet":{kind:"n",q:1},"cuisses de poulet":{kind:"n",q:1},"pilons de poulet":{kind:"n",q:2}}},
  {id:"esc-dinde",icon:"🦃",cat:"prot",label:"Escalopes de dinde",words:["escalope de dinde","escalopes de dinde","dinde"],kind:"n",q:1,store:"boucherie"},
  {id:"esc-veau",icon:"🐄",cat:"prot",label:"Escalopes de veau",words:["escalope de veau","escalopes de veau","veau"],kind:"n",q:1,store:"boucherie"},
  {id:"paupiette",icon:"🐄",cat:"prot",label:"Paupiettes de veau",words:["paupiette"],kind:"n",q:1,store:"boucherie"},
  {id:"crepinette",icon:"🐖",cat:"prot",label:"Crépinettes",words:["crepinette"],kind:"n",q:1,store:"boucherie"},
  {id:"porc",icon:"🐖",cat:"prot",label:"Porc",words:["porc","cote de porc","filet mignon"],kind:"g",q:150,store:"boucherie"},
  {id:"saucisse",icon:"svg:saucisse",cat:"prot",label:"Saucisses",words:["saucisse","chipolata","merguez"],kind:"n",q:2,store:"boucherie"},
  {id:"jambon",icon:"🍖",cat:"prot",label:"Jambon",words:["jambon"],kind:"n",q:2,as:"tranche de jambon",store:"auchan"},
  {id:"cordon-bleu",icon:"🍗",cat:"prot",label:"Cordons bleus",words:["cordon bleu","cordons bleu"],kind:"n",q:1,store:"auchan"},
  {id:"nuggets",icon:"🍗",cat:"prot",label:"Nuggets",words:["nugget"],kind:"n",q:6,store:"auchan"},
  {id:"roti-porc",icon:"🐖",cat:"prot",label:"Rôti de porc",words:["roti de porc"],kind:"g",q:150,store:"boucherie"},
  {id:"agneau",icon:"🐑",cat:"prot",label:"Côtes d'agneau",words:["cote d agneau","cotes d agneau","agneau"],kind:"n",q:2,store:"boucherie"},
  {id:"francfort",icon:"svg:saucisse",cat:"prot",label:"Saucisses de Francfort",words:["saucisse de francfort","francfort","knacki","saucisse de strasbourg"],kind:"n",q:2,store:"auchan"},
  {id:"boudin-noir",icon:"svg:saucisse",cat:"prot",label:"Boudin noir",words:["boudin noir","boudin"],kind:"n",q:1,store:"boucherie"},
  {id:"boudin-blanc",icon:"svg:saucisse",cat:"prot",label:"Boudin blanc",words:["boudin blanc"],kind:"n",q:1,store:"boucherie"},
  {id:"poisson",icon:"🐟",cat:"pois",label:"Poisson",words:["poisson","saumon","cabillaud","colin","lieu","merlu"],kind:"g",q:150,store:"auchan"},
  {id:"saumon-fume",icon:"svg:saumon-fume",cat:"pois",label:"Saumon fumé",words:["saumon fume"],kind:"n",q:2,as:"tranche de saumon fumé",store:"auchan"},
  {id:"truite-fumee",icon:"svg:truite-fumee",cat:"pois",label:"Truite fumée",words:["truite fume","truite fumee"],kind:"n",q:2,as:"tranche de truite fumée",store:"auchan"},
  {id:"crevettes",icon:"🦐",cat:"pois",label:"Crevettes",words:["crevette","gambas"],kind:"g",q:150,store:"auchan"},
  {id:"st-jacques",icon:"🐚",cat:"pois",label:"Noix de Saint-Jacques",words:["saint jacques","st jacques","noix de saint jacques","noix de st jacques"],kind:"n",q:3,store:"auchan"},
  {id:"moules",icon:"🦪",cat:"pois",label:"Moules",words:["moule"],kind:"g",q:1000,store:"auchan"},
  {id:"pdt-surg",icon:"🥔",cat:"fec",label:"Pommes de terre surgelées",words:["pdt surgele","pdt surgelee","pomme de terre surgele","pomme de terre surgelee","pommes de terre surgelee"],kind:"g",q:200,store:"auchan"},
  {id:"frites",icon:"🍟",cat:"fec",label:"Frites",words:["frite","potatoes"],kind:"g",q:250,buy:"pommes de terre (frites maison)",store:"auchan"},
  {id:"pdt",icon:"🥔",cat:"fec",label:"Pommes de terre",words:["pdt","pomme de terre","patate"],kind:"g",q:250,store:"auchan"},
  {id:"pates",icon:"🍝",cat:"fec",label:"Pâtes",words:["pate","spaghetti","tagliatelle","penne","coquillette"],kind:"g",q:100,store:"auchan"},
  {id:"riz",icon:"🍚",cat:"fec",label:"Riz",words:["riz"],kind:"g",q:80,store:"auchan"},
  {id:"beans",icon:"🥫",cat:"fec",label:"Beans",words:["beans","baked beans","haricots a la tomate"],kind:"n",q:1,as:"boîte de beans (400 g)",store:"auchan"},
  {id:"raviolis",icon:"🥫",cat:"fec",label:"Raviolis",words:["ravioli","raviolis"],kind:"n",q:1,as:"boîte de raviolis (400 g)",store:"auchan"},
  {id:"orzo",icon:"🍝",cat:"fec",label:"Orzo",words:["orzo","pates grain de riz","risoni"],kind:"g",q:80,store:"auchan"},
  {id:"ebly",icon:"🌾",cat:"fec",label:"Blé Ebly",words:["ebly","ble ebly","ble tendre","ble"],kind:"g",q:80,store:"auchan"},
  {id:"gnocchis",icon:"🥔",cat:"fec",label:"Gnocchis",words:["gnocchi"],kind:"g",q:150,store:"auchan"},
  {id:"quinoa",icon:"🌾",cat:"fec",label:"Quinoa",words:["quinoa"],kind:"g",q:70,store:"auchan"},
  {id:"tortillas",icon:"🌮",cat:"fec",label:"Tortillas",words:["tortilla","wrap"],kind:"n",q:2,store:"auchan"},
  {id:"semoule",icon:"🌾",cat:"fec",label:"Semoule",words:["semoule"],kind:"g",q:80,store:"auchan"},
  {id:"lentilles",icon:"🫘",cat:"fec",label:"Lentilles",words:["lentille"],kind:"g",q:70,store:"auchan"},
  {id:"legboite",icon:"🫛",cat:"leg",label:"Haricots verts",words:["haricot vert"],kind:"box",store:"auchan"},
  {id:"petitspois",icon:"🫛",cat:"leg",label:"Petits pois",words:["petit pois"],kind:"box",store:"auchan"},
  {id:"flageolets",icon:"🫛",cat:"leg",label:"Flageolets",words:["flageolet"],kind:"box",store:"auchan"},
  {id:"legsurg",icon:"🥦",cat:"leg",label:"Légumes surgelés",words:["haricot vert surgele","legume surgele","legumes surgelee"],kind:"g",q:150,store:"auchan"},
  {id:"soupe",icon:"🍲",cat:"leg",label:"Soupe",words:["soupe","veloute","potage"],kind:"text",line:"légumes pour soupe (à choisir)",store:"fermiers"},
  {id:"tomate",icon:"🍅",cat:"leg",label:"Tomates",words:["tomate"],kind:"n",q:1,store:"auchan"},
  {id:"carotte",icon:"🥕",cat:"leg",label:"Carottes",words:["carotte"],kind:"g",q:100,store:"auchan"},
  {id:"courgette",icon:"🥒",cat:"leg",label:"Courgettes",words:["courgette"],kind:"n",q:0.5,store:"auchan"},
  {id:"concombre",icon:"🥒",cat:"leg",label:"Concombre",words:["concombre"],kind:"n",q:0.25,store:"auchan"},
  {id:"poivron",icon:"🫑",cat:"leg",label:"Poivrons",words:["poivron"],kind:"n",q:0.5,store:"auchan"},
  {id:"aubergine",icon:"🍆",cat:"leg",label:"Aubergines",words:["aubergine"],kind:"n",q:0.5,store:"auchan"},
  {id:"champignon",icon:"🍄",cat:"leg",label:"Champignons",words:["champignon"],kind:"g",q:100,store:"auchan"},
  {id:"brocoli",icon:"🥦",cat:"leg",label:"Brocoli",words:["brocoli"],kind:"g",q:150,store:"auchan"},
  {id:"avocat",icon:"🥑",cat:"leg",label:"Avocats",words:["avocat"],kind:"n",q:0.5,store:"auchan"},
  {id:"epinards",icon:"🥬",cat:"leg",label:"Épinards surgelés",words:["epinard","epinards surgele"],kind:"g",q:150,store:"auchan"},
  {id:"choufleur",icon:"🥦",cat:"leg",label:"Chou-fleur",words:["chou fleur"],kind:"n",q:0.25,store:"auchan"},
  {id:"salade",icon:"🥬",cat:"leg",label:"Salade",words:["salade verte","salade"],kind:"n",q:0.25,store:"auchan"},
  {id:"oeufs",icon:"🥚",cat:"prot",label:"Œufs",words:["oeuf","omelette"],kind:"n",q:2,store:"auchan"},
];
// Aliment reconnu dans un morceau de texte : l'expression la plus longue qui correspond.
// exact : le texte entier doit être l'aliment (« Soupe » oui, « Pommes de terre vache qui rit » non).
// Ingrédients ajoutés dans les réglages (S.foods avec un nom) : mêmes règles que ceux de base.
const FOOD_CATS=["leg","fec","prot","pois","autre"],CAT_ICON={leg:"🥦",fec:"🥔",prot:"🥩",pois:"🐟",autre:"🍽️"};
// Image d'un ingrédient ajouté à la main, d'après son nom (sinon celle de sa famille).
const EMOJI=[["tomate","🍅"],["carotte","🥕"],["courgette","🥒"],["concombre","🥒"],["cornichon","🥒"],["poivron","🫑"],["piment","🌶️"],["aubergine","🍆"],
 ["champignon","🍄"],["brocoli","🥦"],["chou","🥬"],["salade","🥬"],["laitue","🥬"],["epinard","🥬"],["poireau","🥬"],["blette","🥬"],["avocat","🥑"],["mais","🌽"],
 ["oignon","🧅"],["echalote","🧅"],["ail","🧄"],["asperge","🌱"],["navet","🫜"],["radis","🫜"],["betterave","🫜"],["panais","🫜"],["celeri","🫜"],["topinambour","🫜"],["patate douce","🍠"],["potiron","🎃"],["courge","🎃"],["butternut","🎃"],["citrouille","🎃"],
 ["haricot","🫛"],["petit pois","🫛"],["pois","🫛"],["feve","🫛"],["edamame","🫛"],["olive","🫒"],
 ["pomme de terre","🥔"],["patate","🥔"],["frite","🍟"],["pate","🍝"],["spaghetti","🍝"],["nouille","🍜"],["riz","🍚"],["pain","🥖"],["baguette","🥖"],["wrap","🌯"],["tortilla","🌮"],
 ["quinoa","🌾"],["boulgour","🌾"],["ble","🌾"],["semoule","🌾"],["lentille","🫘"],["pois chiche","🫘"],["haricot rouge","🫘"],["gnocchi","🥔"],["polenta","🌽"],
 ["poulet","🍗"],["dinde","🦃"],["canard","🦆"],["lapin","🐇"],["boeuf","🥩"],["steak","🥩"],["veau","🐄"],["agneau","🐑"],["mouton","🐑"],["porc","🐖"],
 ["jambon","🍖"],["lardon","🥓"],["bacon","🥓"],["saucisse","svg:saucisse"],["chorizo","svg:saucisse"],["merguez","svg:saucisse"],["boudin","svg:saucisse"],["andouillette","svg:saucisse"],["oeuf","🥚"],["fromage","🧀"],["tofu","🧈"],
 ["crevette","🦐"],["gambas","🦐"],["langoustine","🦐"],["homard","🦞"],["langouste","🦞"],["crabe","🦀"],["tourteau","🦀"],["calamar","🦑"],["encornet","🦑"],["seiche","🦑"],["poulpe","🐙"],
 ["huitre","🦪"],["moule","🦪"],["coque","🦪"],["bulot","🐚"],["bigorneau","🐚"],["saint jacques","🐚"],["palourde","🐚"],["saumon","🐟"],["thon","🐟"],["sardine","🐟"],["maquereau","🐟"]];
function emojiFor(label){const n=words(label);let best=null,len=0;
  for(const [w,e] of EMOJI)if(w.length>len&&new RegExp(" "+w.replace(/ /g,"[sx]? ")+"[sx]? ").test(n)){best=e;len=w.length}
  return best}
let CUSTOM=[];
const synWords=syn=>String(syn||"").split(",").map(w=>words(w).trim().replace(/s$/,"")).filter(Boolean);
const synKey=t=>words(t).trim().replace(/s$/,"");
const amtMap=r=>{const o={};for(const [t,v] of Object.entries(r.synq||{}))o[synKey(t)]={...v,t};return Object.keys(o).length?o:null};
function setCustom(S){setPlaisir(S);
  const R=id=>S.foods&&S.foods[id]&&!S.foods[id].deleted?S.foods[id]:null;
  HIDDEN=FOODS.filter(f=>R(f.id)&&R(f.id).off).map(f=>R(f.id).label?{...f,label:R(f.id).label}:f); // ingrédients de l'app retirés de la liste
  BASEX=FOODS.filter(f=>!(R(f.id)&&R(f.id).off)).map(f=>{const r0=R(f.id),own=r0&&(r0.syn||r0.synq),r=own?r0:{...(r0||{}),syn:f.syn0,synq:f.synq0};if(!r.syn&&!r0)return f;let x=f;
    if(r.kind&&r.kind!==f.kind&&(f.kind==="g"||f.kind==="n"))x={...x,kind:r.kind,as:undefined}; // au poids ou à la pièce, au choix
    if(r.label)x={...x,label:r.label}; // nom choisi (l'ancien reste reconnu)
    const extra=[...(r.label?synWords(r.label):[]),...synWords(r.syn)];if(r.syn)x={...x,syn:r.syn};if(extra.length)x={...x,words:[...f.words,...extra]};if(amtMap(r))x={...x,amt:amtMap(r)};if(r.synq)x={...x,synq:r.synq};return x});CUSTOM=Object.values(S.foods||{}).filter(r=>r&&!r.deleted&&r.label&&!FOODS.some(f=>f.id===r.id))
  .map(r=>({id:r.id,icon:emojiFor(r.label)||CAT_ICON[r.cat],cat:r.cat,label:r.label,syn:r.syn||"",
    words:[r.label,...String(r.syn||"").split(",")].map(w=>words(w).trim().replace(/s$/,"")).filter(Boolean),kind:r.kind,q:r.q,store:r.store||"auchan",amt:amtMap(r),synq:r.synq||null,custom:true}))}
// synonymes ajoutés aux ingrédients fournis par l'app (S.foods[id].syn)
let BASEX=FOODS,HIDDEN=[];
const hiddenFoods=()=>HIDDEN;
const baseLabel=id=>(FOODS.find(f=>f.id===id)||{}).label;
const baseWords=id=>((FOODS.find(f=>f.id===id)||{}).words||[]).filter(w=>w!==words(baseLabel(id)).trim().replace(/s$/,""));
const allFoods=()=>[...BASEX,...CUSTOM];
// Aliments inconnus d'une suite (« Saucisses, Asperges » → ["Asperges"]) : ni ingrédient, ni recette, ni déjà à classer ou écarté.
// Repas pris dehors (restaurant, chez des amis…) : rien à acheter, jamais proposé comme plat
const OUT="Repas à l'extérieur";
// (restaurant, invitation, « chez Paul »… : tout est rangé sous « Repas à l'extérieur »)
const isOut=t=>/^(repas (a )?l ?exterieur|(a )?l ?exterieur|exterieur|restaurant|au restaurant|resto|au resto|dehors|invitation|invitee?s?|chez .+|(a )?(sailly|trith|stella))$/.test(plain(t).replace(/['’]/g," ").replace(/\s+/g," ").trim());
function unknownFoods(S,text){
  if(isOut(text))return[];
  const parts=String(text||"").split(/\s*(?:,|\+|\bet\b)\s*/i).map(x=>x.trim()).filter(Boolean);
  const seen=new Set(Object.values(S.foods||{}).filter(r=>r&&r.label).map(r=>plain(r.label)));
  return parts.filter(p=>!foodFor(p)&&!recipeNamed(S,p)&&!seen.has(plain(p))&&(seen.add(plain(p)),true));
}
function foodFor(name,exact){
  const n=words(name);let best=null,len=0,bw=null;
  for(const f of [...CUSTOM,...BASEX])for(const w of f.words){const re=" "+w.replace(/ /g,"[sx]? ")+"[sx]? "; // à égalité, l'ingrédient créé gagne
    if(w.length>len&&new RegExp(exact?"^"+re+"$":re).test(n)){best=f;len=w.length;bw=w}}
  // synonyme avec sa propre quantité (ex. « steak » 1 pièce, « rumsteck » 180 g) : on l'achète sous ce nom
  const a=best&&best.amt&&best.amt[bw];
  return a?{...best,kind:a.kind,q:a.q,as:undefined,own:true,buy:a.t}:best;
}
// Ingrédient « pour 1 personne » d'un aliment (portion réglée dans S.foods, sinon par défaut).
function foodLine(S,f,name){
  const q=f.own?f.q:(S.foods&&S.foods[f.id]&&!S.foods[f.id].deleted&&S.foods[f.id].q)||f.q;
  const nm=name.trim().replace(/^(\p{Lu})(?=\p{Ll})/u,c=>c.toLowerCase()); // « Poulet » → « poulet », « PDT » inchangé
  if(f.kind==="g")return q+" g de "+nm;
  if(f.kind==="n"&&f.as)return String(q).replace(".",",")+" "+f.as; // ex. « 1 boîte de beans (400 g) »
  if(f.kind==="n")return String(q).replace(".",",")+" "+nm;
  if(f.kind==="text")return f.line;
  return nm; // boîte : comptée par personne par Qty.buy
}
// Morceaux d'une suite d'aliments avec leur famille (affichage en étiquettes), ou null si ce n'est pas une suite.
function suiteTags(S,text){
  if(isOut(text))return null;
  if(!suite(S,text))return null;
  return String(text).split(/\s*(?:,|\+|\bet\b)\s*/i).map(x=>x.trim()).filter(Boolean).map(p=>{const f=foodFor(p);return{t:p,cat:recipeNamed(S,p)?"rcp":f?f.cat:"autre"}});
}
// Sur la liste : le nom complet de l'ingrédient (« Épinards » → « épinards surgelés »), sauf pour les familles larges
// où le mot tapé est plus précis (« bavette » reste « bavette » plutôt que « viande rouge »).
const GENERIC=["viande","poisson","porc"];
// Suite d'aliments (« viande rouge, haricots verts, PDT surgelés ») → recette virtuelle pour 1 personne, ou null.
// Une recette enregistrée peut faire partie de la suite (« Carbonade flamande, Frites ») : ses ingrédients sont repris,
// et la suite est comptée pour le nombre de personnes de la recette (les aliments sont multipliés d'autant).
const recipeNamed=(S,p)=>Object.values(S.recipes||{}).find(r=>r&&!r.deleted&&r.name&&plain(r.name)===plain(p));
function suite(S,text){
  if(isOut(text))return null;
  const parts=String(text||"").split(/\s*(?:,|\+|\bet\b)\s*/i).map(x=>x.trim()).filter(Boolean);
  if(!parts.length||(parts.length===1&&!foodFor(parts[0],true)))return null;
  const recs=parts.map(p=>recipeNamed(S,p)),B=(recs.find(Boolean)||{}).serves||1,ings=[];
  parts.forEach((p,i)=>{const r=recs[i];
    if(r){for(const g of r.ingredients||[])ings.push({t:(r.serves||4)===B?g.t:Qty.buy(g.t,B/(r.serves||4),r.serves||4),store:g.store||"auchan"});return}
    const f=foodFor(p),t=f?foodLine(S,f,GENERIC.includes(f.id)?p:f.buy||f.label):p;
    ings.push({t:f&&B>1&&f.kind!=="text"?Qty.buy(t,B,1):t,store:f?f.store:"auchan"})});
  return{name:text,serves:B,virtual:true,ingredients:ings};
}
// Clés : « AAAA-MM-JJ-s » repas principal, « AAAA-MM-JJ-s2 » 2e plat du même repas.
const isSecond=key=>/\d$/.test(key);
// Dates « AAAA-MM-JJ » : jour de la semaine 1 (lundi) … 7 (dimanche), décalage, lundi de la semaine.
const addDays=(ymd,n)=>new Date(Date.parse(ymd)+n*DAY).toISOString().slice(0,10);
const weekday=ymd=>((new Date(Date.parse(ymd)).getUTCDay()+6)%7)+1;
const mondayOf=ymd=>addDays(ymd,1-weekday(ymd));

// Une habitude vise un type de plat (h.type) ou une recette précise (h.recipe).
const habitMatches=(S,h,name)=>{
  if(h.recipe){const r=(S.recipes||{})[h.recipe],first=String(name).split(/\s*(?:,|\+)\s*/)[0]; // « Recette, accompagnement »
    return!!(r&&!r.deleted&&[name,first].some(x=>plain(r.name).trim()===plain(x).trim()))}
  return typeOf(name)===h.type;
};
// Habitudes attendues pour un créneau (objets habitude).
function habitsFor(S,key){
  const ymd=key.slice(0,10),wd=weekday(ymd),slot=key.slice(-1),mon=mondayOf(ymd),out=[];
  for(const h of Object.values(S.habits||{})){
    if(h.deleted||h.state!=="on"||h.slot!==slot||!h.days.includes(wd))continue;
    const done=h.days.some(d=>{if(d===wd)return false;const m=(S.meals||{})[addDays(mon,d-1)+"-"+slot];return m&&!m.deleted&&m.text&&habitMatches(S,h,m.text)});
    if(!done)out.push(h);
  }
  return out;
}
// Types d'habitude attendus pour un créneau (« 2026-10-12-s »). Habitude sur plusieurs jours (« vendredi ou samedi ») :
// ignorée si le type est déjà prévu un autre de ces jours dans la même semaine.
function habitTypesFor(S,key){
  const ymd=key.slice(0,10),wd=weekday(ymd),slot=key.slice(-1),mon=mondayOf(ymd),out=[];
  for(const h of Object.values(S.habits||{})){
    if(h.deleted||h.state!=="on"||h.slot!==slot||!h.days.includes(wd))continue;
    const done=h.days.some(d=>{if(d===wd)return false;const m=(S.meals||{})[addDays(mon,d-1)+"-"+slot];return m&&!m.deleted&&m.text&&typeOf(m.text)===h.type});
    if(!done)out.push(h.type);
  }
  return out;
}

// Apprentissage sur les 8 semaines complètes précédant celle de « today » :
// un type présent au moins 3 semaines sur 8 sur un créneau, et au moins une fois sur deux quand ce créneau a un repas
// → habitude ; même règle sur deux jours voisins (« vendredi ou samedi soir »).
// Pour chaque habitude active : dernière date où elle a été suivie (seen) ; oubliée après 24 mois sans être suivie.
function learnHabits(S,today){
  const mon=mondayOf(today),start=addDays(mon,-56),cells={},any={};
  const put=(o,k,w)=>(o[k]=o[k]||new Set()).add(w);
  for(const [k,m] of Object.entries(S.meals||{})){
    if(m.deleted||!m.text)continue;const ymd=k.slice(0,10);if(ymd<start||ymd>=mon)continue;
    const w=Math.floor((Date.parse(ymd)-Date.parse(start))/(7*DAY)),wd=weekday(ymd),s=k.slice(-1),t=typeOf(m.text);
    put(any,wd+"|"+s,w);if(t)put(cells,t+"|"+wd+"|"+s,w);
  }
  const get=(o,k)=>o[k]||new Set(),union=(...a)=>new Set(a.flatMap(x=>[...x]));
  const ok=(W,A)=>W.size>=3&&W.size*2>=A.size,add=[];
  for(const t of TYPE_IDS)for(const s of ["m","s"]){
    const W=wd=>get(cells,t+"|"+wd+"|"+s),A=wd=>get(any,wd+"|"+s),used=new Set();
    // d'abord les paires : retenues si elles expliquent au moins 2 semaines de plus que le meilleur des deux jours seuls
    for(let wd=1;wd<=6;wd++){
      if(used.has(wd))continue;
      const P=union(W(wd),W(wd+1));
      if(ok(P,union(A(wd),A(wd+1)))&&P.size>=Math.max(W(wd).size,W(wd+1).size)+2){add.push({days:[wd,wd+1],slot:s,type:t});used.add(wd);used.add(wd+1)}
    }
    for(let wd=1;wd<=7;wd++)if(!used.has(wd)&&ok(W(wd),A(wd)))add.push({days:[wd],slot:s,type:t});
  }
  const drop=[],seen={};
  for(const h of Object.values(S.habits||{})){
    if(h.deleted||h.state!=="on")continue;
    let last=null;
    for(const [k,m] of Object.entries(S.meals||{})){
      if(m.deleted||!m.text)continue;const ymd=k.slice(0,10);
      if(ymd>=today||k.slice(-1)!==h.slot||!h.days.includes(weekday(ymd)))continue;
      if(habitMatches(S,h,m.text)&&(!last||ymd>last))last=ymd;
    }
    if(last)seen[h.id]=last;
    const ref=[last,h.last,h.since].filter(Boolean).sort().pop();
    if(ref&&Date.parse(today)-Date.parse(ref)>HABIT_TTL)drop.push(h.id);
  }
  // Habitudes qui évoluent : un nouveau rythme détecté remplace une habitude qui n'est plus suivie depuis 8 semaines
  // (même plat à d'autres jours → nouveaux jours ; autre plat aux mêmes jours → nouveau plat). Sinon, nouvelle habitude.
  const recent=id=>seen[id]&&seen[id]>=start,change=[],fresh=[];
  for(const c of add){
    const active=Object.values(S.habits||{}).filter(h=>!h.deleted&&h.state==="on"&&h.slot===c.slot&&!change.some(x=>x.id===h.id));
    const same=active.find(h=>!h.recipe&&h.type===c.type&&h.days.some(d=>c.days.includes(d)));
    if(same){if(same.days.join()!==c.days.join()&&!recent(same.id))change.push({id:same.id,days:c.days});continue}
    const moved=active.find(h=>!h.recipe&&h.type===c.type&&!recent(h.id));
    if(moved){change.push({id:moved.id,days:c.days});continue}
    const replaced=active.find(h=>h.days.some(d=>c.days.includes(d))&&!recent(h.id));
    if(replaced){change.push({id:replaced.id,type:c.type,recipe:null,days:c.days});continue}
    fresh.push(c);
  }
  return{add:fresh,drop:drop.filter(id=>!change.some(x=>x.id===id)),seen,change};
}

// Tirage pseudo-aléatoire reproductible (ordre propre à chaque créneau quand des plats sont à égalité).
function seeded(str){let h=2166136261;for(const c of String(str))h=Math.imul(h^c.charCodeAt(0),16777619);
  return()=>{h^=h<<13;h^=h>>>17;h^=h<<5;return((h>>>0)%10000)/10000}}

// Suggestions pour un créneau (slotKey « AAAA-MM-JJ-s ») ou, à défaut, pour aujourd'hui :
// - candidats : les recettes, plus les plats déjà mangés saisis sans recette ;
// - exclus : les plats déjà prévus la même semaine, hors saison ;
// - l'écart en jours avec le repas le plus proche (passé ou prévu) du même plat décide :
//   d'abord le type d'habitude du créneau, puis les plats pas mangés à moins d'un mois, puis les plus anciens.
// Association retirée à la main (« Base, accompagnement » en combo « off ») ?
function offPair(S,base,side){const k=t=>plain(t).trim(),want=k(base)+"|"+k(side);
  return Object.values(S.combos||{}).some(c=>c&&!c.deleted&&c.kind==="off"&&(([b,...r])=>k(b)+"|"+k(r.join(", ")))(String(c.text).split(/\s*,\s*/))===want)}
// Plat gourmand : recette cochée (le plat ou un de ses éléments), ou junk food (reconnue par son nom)
function isGourmand(S,t){const k=x=>plain(x).trim(),g=new Set(Object.values(S.recipes||{}).filter(r=>r&&!r.deleted&&r.name&&r.gourmand===true).map(r=>k(r.name)));
  return !!t&&(g.has(k(t))||String(t).split(/\s*(?:,|\+|\bet\b)\s*/i).some(p=>g.has(k(p)))||typeOf(t)==="burger")}
function suggest(S,today,n,exclude,rnd,slotKey){
  setPlaisir(S);
  const ref=slotKey?slotKey.slice(0,10):today,mon=mondayOf(ref),sun=addDays(mon,6),month=+ref.slice(5,7);
  rnd=rnd||(slotKey?seeded(slotKey):Math.random);
  const key=s=>plain(s).trim(),dates={};
  for(const [k,m] of Object.entries(S.meals||{})){
    if(m.deleted||!m.text||k===slotKey)continue;
    (dates[key(m.text)]=dates[key(m.text)]||[]).push(k.slice(0,10));
    // chaque élément compte aussi : « Courgettes farcies, Orzo » mangé hier → la recette Courgettes farcies aussi
    const parts=String(m.text).split(/\s*(?:,|\+|\bet\b)\s*/i).filter(Boolean);
    if(parts.length>1)for(const p of parts)(dates[key(p)]=dates[key(p)]||[]).push(k.slice(0,10));
  }
  const names=new Map();
  // une recette est proposée avec ce qu'on a déjà mis avec elle dans un repas (« Courgettes farcies, Orzo »),
  // tiré au hasard s'il y a eu plusieurs accompagnements ; seule si elle n'en a jamais eu
  const split=t=>String(t).split(/\s*(?:,|\+|\bet\b)\s*/i).filter(Boolean);
  // plat principal : une recette, une viande ou un poisson, ou un plat reconnu (gratin, chili…) qui n'est pas un aliment de base (riz, pâtes)
  const recKeys=new Set(Object.values(S.recipes||{}).filter(r=>r&&!r.deleted&&r.name).map(r=>key(r.name)));
  const isMain=x=>{if(recKeys.has(key(x)))return true;const f=foodFor(x);return f?f.cat==="prot"||f.cat==="pois":!!typeOf(x)};
  // deux plats principaux le même jour (« Hachis parmentier, Chili con carne ») : ce n'est pas un plat + accompagnement
  const twoMains=t=>split(t).filter(isMain).length>=2;
  const withs={};
  for(const m of [...Object.values(S.meals||{}),...Object.values(S.combos||{})]){if(!m||m.deleted||!m.text||m.kind==="off"||m.kind==="refus"||twoMains(m.text)||isOut(m.text))continue;const p=split(m.text);if(p.length<2)continue;
    for(const x of p){const s=withs[key(x)]=withs[key(x)]||new Map();s.set(key(m.text),m.text)}}
  for(const r of Object.values(S.recipes||{}))if(!r.deleted&&r.name&&!recipeDessert(r)){
    const opts=new Map([...(withs[key(r.name)]||[])].filter(([,t])=>!offPair(S,r.name,split(t).filter(y=>key(y)!==key(r.name)).join(", "))));
    const list=[...opts.values()].sort(),full=list.length?list[Math.floor(rnd()*list.length)%list.length]:r.name;
    names.set(key(full),{name:full,season:recipeSeason(r),dk:key(r.name)}); // dk : dates de la recette elle-même
  }
  // plats déjà faits, sauf les desserts (recette « Dessert », gâteau…) et ce qui n'est fait que d'ingrédients « Autres »
  const dessert=x=>{const r=Object.values(S.recipes||{}).find(r=>r&&!r.deleted&&r.name&&key(r.name)===key(x));return r?recipeDessert(r):guessDessert(x)};
  const onlyOther=t=>{const p=String(t).split(/\s*(?:,|\+|\bet\b)\s*/i).filter(Boolean);return p.length&&p.every(x=>{const f=foodFor(x);return dessert(x)||(f&&f.cat==="autre")})};
  // un plat composé avec une recette (« Courgettes farcies, Orzo ») est déjà proposé par la recette (avec un de ses accompagnements)
  const withRecipe=t=>{const p=split(t);return p.length>1&&p.some(x=>recKeys.has(key(x)))};
  for(const [k,m] of Object.entries(S.meals||{})){if(m.deleted||!m.text)continue;
    // deux plats principaux : chacun est proposé seul
    for(const t of twoMains(m.text)?split(m.text).filter(x=>isMain(x)&&!recKeys.has(key(x))):[m.text])
      if(!names.has(key(t))&&!onlyOther(t)&&!withRecipe(t)&&!isOut(t))names.set(key(t),{name:t,season:guessSeason(t)})}
  // associations ajoutées à la main sans recette (« Pâtes, Œufs ») : candidates comme un plat déjà fait
  for(const c of Object.values(S.combos||{}))if(c&&!c.deleted&&c.kind!=="plaisir"&&c.kind!=="off"&&c.kind!=="refus"&&c.text&&!twoMains(c.text)&&!names.has(key(c.text))&&!onlyOther(c.text)&&!withRecipe(c.text))names.set(key(c.text),{name:c.text,season:guessSeason(c.text)});
  const ex=new Set((exclude||[]).map(key)),t0=Date.parse(ref),todayT=Date.parse(today);
  // junk food : une fois toutes les 2 semaines au plus (pas proposée s'il y en a une prévue ou mangée à moins de 14 jours du créneau)
  const near={};
  for(const [k,m] of Object.entries(S.meals||{})){if(m.deleted||!m.text||k===slotKey)continue;const t=typeOf(m.text);
    if(!RARE_TYPES[t])continue;const gap=Math.abs(Date.parse(k.slice(0,10))-t0)/DAY;if(gap<RARE_TYPES[t])near[t]=true}
  const capped=x=>{const t=typeOf(x);return !!(RARE_TYPES[t]&&near[t])};
  // Plats gourmands (case « Plat gourmand » de la recette) : 4 au plus dans la semaine du créneau ; un même plat pas deux fois
  // en 30 jours ; gratins de pâtes et pâtes riches (gourmands de type pâtes) : une seule famille, après l'un d'eux aucun
  // pendant 4 semaines, ensuite un seul, tiré au hasard
  const gKeys=new Set(Object.values(S.recipes||{}).filter(r=>r&&!r.deleted&&r.name&&r.gourmand===true).map(r=>key(r.name)));
  // la junk food (burger, pizza…, reconnue par son nom) compte aussi comme plat gourmand, sans case à cocher
  const isG=t=>gKeys.has(key(t))||split(t).some(p=>gKeys.has(key(p)))||typeOf(t)==="burger",isFam=t=>isG(t)&&typeOf(t)==="pates";
  let gWeek=0,famNear=false;
  for(const [k,m] of Object.entries(S.meals||{})){if(m.deleted||!m.text||k===slotKey||!isG(m.text))continue;const d=k.slice(0,10);
    if(d>=mon&&d<=sun)gWeek++;
    if(isFam(m.text)&&Math.abs(Date.parse(d)-t0)/DAY<30)famNear=true}
  const gBlocked=x=>{if(!isG(x.name))return false;if(gWeek>=4||(famNear&&isFam(x.name)))return true;
    return [...(dates[key(x.name)]||[]),...(x.dk?dates[x.dk]||[]:[])].some(d=>Math.abs(Date.parse(d)-t0)/DAY<30)};
  const rows=[];
  for(const [k,x] of names){
    if(ex.has(k)||!inSeason(x.season,month)||capped(x.name)||gBlocked(x))continue;
    const ds=[...new Set([...(dates[k]||[]),...(x.dk?dates[x.dk]||[]:[])])];
    if(ds.some(d=>d>=mon&&d<=sun))continue; // déjà prévu (ou mangé) cette semaine-là
    const gap=ds.length?Math.min(...ds.map(d=>Math.abs(Date.parse(d)-t0)/DAY)):null;
    const past=ds.filter(d=>d<today).sort().pop();
    rows.push({name:x.name,gap,days:past?Math.round((todayT-Date.parse(past))/DAY):null,score:Math.min(gap==null?400:gap,400)+rnd()*20});
  }
  // famille gratins de pâtes / pâtes riches : un seul candidat, tiré au hasard
  const fam=rows.filter(x=>isFam(x.name));
  if(fam.length>1){const keep=fam[Math.floor(rnd()*fam.length)%fam.length];for(const x of fam)if(x!==keep)rows.splice(rows.indexOf(x),1)}
  const hs=slotKey?habitsFor(S,slotKey):[],types=hs.filter(h=>!h.recipe).map(h=>h.type);
  const tag=x=>{const h=hs.find(h=>habitMatches(S,h,x.name));return h?(h.recipe?"recette":h.type):null};
  // recette d'habitude en tête, puis les plats du type d'habitude
  const habit=rows.filter(x=>tag(x)).sort((a,b)=>(tag(b)==="recette")-(tag(a)==="recette")||b.score-a.score).map(x=>({...x,habit:tag(x)}));
  // aucun plat connu pour une habitude de type : on propose le type lui-même (« Pâtes », « Soupe »…)
  for(const t of types)if(!habit.some(x=>x.habit===t)){
    const dish=(TYPES.find(y=>y.id===t)||{}).dish,dk=key(dish||"");
    if(dish&&!ex.has(dk)&&!capped(dish)&&!gBlocked({name:dish})&&!(dates[dk]||[]).some(d=>d>=mon&&d<=sun))habit.push({name:dish,days:null,habit:t});
  }
  const rest=rows.filter(x=>!tag(x));
  const fresh=rest.filter(x=>x.gap==null||x.gap>20).sort((a,b)=>b.score-a.score); // plat ordinaire : pas fait depuis plus de 20 jours
  const recent=rest.filter(x=>x.gap!=null&&x.gap<=20).sort((a,b)=>b.score-a.score); // sinon, en dernier recours
  return [...habit,...fresh,...recent].slice(0,n).map(({name,days,habit})=>({name,days,habit:habit||null}));
}

// On ne garde que des champs attendus, aux types attendus.
// Recettes importées de Marmiton ou CuisineAZ (lien d'origine gardé)
const SOURCE=/^https:\/\/(www\.)?(marmiton\.org|cuisineaz\.com)\/recettes\/[\w\-.%]+\.aspx$/i;
const ENT={amp:"&",quot:'"',apos:"'",lt:"<",gt:">",nbsp:" ",eacute:"é",egrave:"è",ecirc:"ê",agrave:"à",acirc:"â",ccedil:"ç",ocirc:"ô",ucirc:"û",icirc:"î",ugrave:"ù",oelig:"œ",rsquo:"’",lsquo:"‘",laquo:"«",raquo:"»",deg:"°",frac12:"½",frac14:"¼",frac34:"¾"};
const unent=t=>String(t||"").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi,(m,e)=>e[0]==="#"?String.fromCodePoint(e[1].toLowerCase()==="x"?parseInt(e.slice(2),16):+e.slice(1)):ENT[e.toLowerCase()]??m)
  .replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
// « PT1H30M » → 90
const isoMinutes=d=>{const m=String(d||"").match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);return m?(+m[1]||0)*1440+(+m[2]||0)*60+(+m[3]||0):0};
// ligne d'ingrédient d'un site → format de l'app : « 1 sachet(s) Levure chimique » → « 1 sachet de levure chimique »
const UNIT="g|kg|mg|cl|ml|dl|l|sachets?|pots?|bo[iî]tes?|tranches?|cuill[eè]res? [àa] (?:soupe|caf[ée])|c\\. [àa] (?:soupe|caf[ée])|c\\. [àa] [sc]\\.|pinc[ée]es?|verres?|gousses?|brins?|feuilles?|bottes?|bouquets?|tablettes?|paquets?|morceaux?|filets?|bols?|tasses?|zestes?|barquettes?|bocaux|bocal|briques?|rouleaux?|rouleau|poign[ée]es?|cubes?|noix|noisettes?|carr[ée]s?|branches?|tiges?|pieds?";
const QTY="(?:\\d+(?:[.,]\\d+)?(?: [½¼¾])?|\\d+\\/\\d+|[½¼¾])";
const UNIT_RE=new RegExp("^("+QTY+"\\s*(?:"+UNIT+"))\\s+(\\S.*)$","i");
// après une quantité de 1 ou moins, l'unité au singulier (« 1 paquets » → « 1 paquet »)
const UNIT_ONE=new RegExp("^("+QTY+"\\s+)(cuill[eè]re|paquet|sachet|pot|bo[iî]te|tranche|pinc[ée]e|verre|gousse|brin|feuille|botte|bouquet|tablette|filet|bol|tasse|zeste|barquette|brique|poign[ée]e|cube|carr[ée]|branche|tige|pied)s\\b","i");
function tidyIngredient(line){
  let t=unent(line).replace(/\s*,\s*$/,"");
  // « 0.5 » → « ½ », « 1.5 » → « 1 ½ », « 1.2 » → « 1,2 »
  const metric=/^\d+\.\d+\s+(?:kg|g|mg|l|cl|ml|dl)\b/i.test(t); // poids et volumes : « 1,5 kg »
  t=t.replace(/^(\d+)\.(\d+)(?=\s)/,(m,a,b)=>{const f=!metric&&{"5":"½","25":"¼","75":"¾"}[b];return f?(a==="0"?f:a+" "+f):a+","+b});
  t=t.replace(new RegExp("^("+QTY+"\\s+)pi[eè]ces?\\s+(?:de\\s+|d['’]\\s*)","i"),"$1"); // « 4 pièces de tortillas » → « 4 tortillas »
  const q=t.match(/^(\d+(?:[.,]\d+)?)?\s?([½¼¾])?(?=\s)/),n=q?(q[1]?parseFloat(q[1].replace(",",".")):0)+(q[2]?0.5:0):1;
  t=t.replace(/\((e?s|x)\)/gi,(m,p)=>n>1?p:""); // « gousse(s) » : accordé à la quantité
  if(n<=1)t=t.replace(UNIT_ONE,"$1$2");
  const m=t.match(UNIT_RE);
  if(m){let unit=m[1],rest=m[2];
    // l'unité en minuscules, accordée (« 2 Gousse » → « 2 gousses ») ; g, ml, cl… inchangés
    unit=unit.replace(new RegExp("^("+QTY+"\\s*)(.+)$"),(a,q,u)=>{u=u.toLowerCase();return q+(/^(g|kg|mg|cl|ml|dl|l)$/.test(u)||!root.Qty||!root.Qty.agree?u:root.Qty.agree(u,n))});
    if(/^garni\b/i.test(rest)&&/bouquet/i.test(unit))return (unit+" "+rest.toLowerCase()).slice(0,200); // « 1 bouquet garni »
    // unité répétée : « 2 gousses Gousses d'ail » → « 2 gousses d'ail »
    const u=unit.replace(new RegExp("^"+QTY+"\\s*"),"").toLowerCase().replace(/s$/,""),w=rest.match(/^(\S+?)s?(?=\s|$)/);
    if(w&&u.length>2&&w[1].toLowerCase()===u)rest=rest.slice(w[0].length).trimStart();
    if(!rest)return unit;
    if(/^((?:petites?|moyennes?|grosses?|grandes?)\s+(?:de\s|d['’])|de\s|d['’]|du\s|des\s|à\s|au\s|aux\s)/i.test(rest))return (unit+" "+rest).slice(0,200);
    const low=rest.charAt(0).toLowerCase()+rest.slice(1);
    return (unit+(/^[aeiouhâàéèêëîïôûœ]/i.test(low)&&!/^h(aricot|achis|omard)/i.test(low)?" d'":" de ")+low).slice(0,200)}
  // sans unité : « 3 Oeufs » → « 3 oeufs », « ½ oignons rouges » → « ½ oignon rouge »
  const p=t.match(new RegExp("^("+QTY+")\\s+(\\S.*)$"));
  if(p){const rest=p[2].replace(/^\p{Lu}(?=\p{Ll})/u,c=>c.toLowerCase());t=p[1]+" "+(root.Qty&&root.Qty.agree?root.Qty.agree(rest,n):rest)}
  return t.slice(0,200);
}
// Recette prévue pour un autre nombre que 3 ou 4 personnes : adaptée pour 3 ou 4, celui qui donne les quantités
// les plus rondes (pour 6 : 3 œufs → 2 œufs pour 4 plutôt que 1 ½ pour 3). À égalité, le nombre qui tombe exactement
// (2 → 4, 6 → 3, 8 → 4), puis 4.
function adaptServes(serves,ingredients,steps){
  const Q=root.Qty;if(!(serves>=1)||serves===3||serves===4||!Q||!Q.cook)return{serves,ingredients,steps,from:null};
  const rough=(t,f)=>{const p=Q.parse(t);if(p.n==null)return 0;const x=p.n*f;
    if(p.kind==="mass"||p.kind==="vol")return Math.abs(x-Math.round(x/5)*5)<1e-9?0:0.5; // grammes, ml : multiples de 5
    const r=Math.abs(x-Math.round(x));return r<1e-9?0:Math.abs(r-0.5)<1e-9?1:2}; // pièces, cuillères : entiers, sinon demis
  const exact=T=>serves%T===0||T%serves===0,pen=T=>ingredients.reduce((a,t)=>a+rough(t,T/serves),0);
  const p3=pen(3),p4=pen(4),T=p3!==p4?(p3<p4?3:4):exact(3)!==exact(4)?(exact(3)?3:4):4,f=T/serves;
  return{serves:T,ingredients:ingredients.map(t=>Q.cook(t,f,true)),steps:steps?Q.cookSteps(steps,f,ingredients,true):steps,from:serves};
}
// « Sel, poivre », « sel et poivre du moulin » : deux ingrédients (sans quantité, contenant sel ou poivre)
function splitSeasoning(lines){return lines.flatMap(l=>{const t=String(l).trim();
  if(/\d/.test(t)||!/\b(sel|poivre)\b/i.test(plain(t)))return[t];
  let p=t.split(/\s*(?:,|;|\/|&|\bet\b)\s*/i).map(x=>x.trim()).filter(Boolean);
  // « Sel poivre », sans séparateur : coupé avant le 2e mot (sel ou poivre)
  if(p.length===1){const w=[...plain(t).matchAll(/\b(sel|poivre)\b/g)];if(w.length===2&&w[1].index>0)p=[t.slice(0,w[1].index).trim(),t.slice(w[1].index).trim()]}
  return p.length>1&&p.every(x=>x.split(/\s+/).length<=4)?p.map(x=>x.charAt(0).toLowerCase()+x.slice(1)):[t]})}
// réponse de la fonction « recette » (données schema.org de la page) → recette prête à vérifier et enregistrer
function fromSchema(x,url){
  const name=unent(x&&x.name).replace(/\s*[:\-–|]\s*(la meilleure recette|recette).*$/i,"").replace(/^(.{6,}?)\s+:\s+.*$/,"$1").replace(/^recette\s+(?:de\s+|d['’]\s*)?/i,"").replace(/^./,c=>c.toUpperCase()).slice(0,80);
  const y=[].concat(x&&x.yield||[]).map(String).join(" "),serves=Math.min(30,Math.max(1,parseInt((y.match(/\d+/)||[])[0],10)||4));
  const ingredients=splitSeasoning([].concat(x&&x.ingredients||[]).map(tidyIngredient).filter(Boolean)).slice(0,80);
  const st=[].concat(x&&x.steps||[]).slice(0,80),lines=[];let k=0;
  for(const p of st){const sec=unent(p&&p.s),t=unent(p&&p.t);if(sec&&sec!==lines.__sec){lines.push("# "+sec);lines.__sec=sec;k=0}if(t)lines.push(`${++k}. ${t}`)}
  // dessert (gâteau, tarte…) : gardé pour son nombre de parts, pas ramené à 3 ou 4
  const prep=isoMinutes(x&&x.prep),a=guessDessert(name)?{serves,from:null,ingredients,steps:lines.join("\n")}:adaptServes(serves,ingredients,lines.join("\n"));
  return{name,serves:a.serves,from:a.from,ingredients:a.ingredients,steps:String(a.steps||"").slice(0,4000),source:SOURCE.test(url||"")?url:null,prep:prep||null};
}
// Période planifiée (du samedi au vendredi) : les 7 soirs et les midis du samedi et du dimanche
function planSlots(ymd){const d=new Date(ymd+"T12:00"),toSat=(6-d.getDay()+7)%7||7,sat=addDays(ymd,toSat),out=[];
  for(let i=0;i<7;i++){const k=addDays(sat,i);if(i<2)out.push(k+"-m");out.push(k+"-s")}return out}
// « 1 boîte de moyenne de tomates » (ancienne lecture des recettes), « 1 moyenne boîte » → « 1 boîte moyenne »
function boxFix(t){return t.replace(/\b(bo[iî]tes?) de (petites?|moyennes?|grosses?|grandes?) (de\s|d['’])/gi,(m,b,a,d)=>/^moy/i.test(a)?b+" "+a+" "+d:a+" "+b+" "+d)
  .replace(/\b(moyennes?) (bo[iî]tes?)\b/gi,"$2 $1")}
// Texte de recette collé : ingrédients, étapes, ou les deux. Titres « Ingrédients » / « Préparation » reconnus ;
// sans titre, une ligne est une étape si c'est une phrase (verbe en tête, longue, « Étape 2 »…), sinon un ingrédient.
// Après la première étape, la suite est faite d'étapes (sauf un nouveau titre « Ingrédients »).
const STEP_VERB=/^(ajout|mett|met\b|mel|mél|coup|epluch|éplouch|éplu|prech|préch|vers|laiss|cuir|cuis|faire|fait|serv|depos|dépos|dispos|enfourn|egout|égout|batt|incorpor|sal(er|ez)\b|poivr(er|ez)\b|port(er|ez)\b|remu|repart|répart|hach|emin|émin|lav|pel(er|ez)\b|plac|retir|reserv|réserv|fouett|chauff|rechauff|réchauff|dor(er|ez)\b|saupoudr|arros|nap|couvr|recouvr|mix|travaill|form|roul|etal|étal|beurr|graiss|huil|assaison|rect|rinc|plong|egrain|égrain|decoup|découp|tranch|râp|rap(er|ez)\b|press|mélang|melang|déglac|deglac|fair|prenez|prendre|commenc|termin|lorsque|quand|pendant|dans un|dans une|une fois|enfin|ensuite|puis|pour finir)/i;
function splitPaste(v){
  const out={ingredients:[],steps:[],pour:0,name:""};let mode="",before=[];
  const all=String(v||"").split(/\r?\n/),hasHead=all.some(l=>/^\W*ingr[ée]dients?\b/i.test(l.trim()));
  for(let l of all){
    const num=/^\s*(?:\d+\s*[.)]|[ée]tape\s*\d+\s*[:.)-]?)\s*/i.test(l);
    l=l.replace(/^\s*(?:[-•*·▪◦–—]|\d+[.)](?=\s)|[ée]tape\s*\d+\s*[:.)-]?)\s*/i,"").trim();
    if(!l)continue;
    if(/^ingr[ée]dients?\b\s*(?:\(.*\))?\s*:?$/i.test(l)||/^ingr[ée]dients?\s+pour\b/i.test(l)){mode="ing";const p=l.match(/(\d+)\s*(?:pers|parts?|couverts?)/i);if(p)out.pour=+p[1];continue}
    if(/^(pr[ée]paration|[ée]tapes?|instructions?|d[ée]roul[ée]|recette|cuisson)\b\s*:?\s*$/i.test(l)){mode="step";continue}
    // ligne d'infos (« Préparation : 10 min · Cuisson : 1 h · Pour 4 personnes ») : seulement le nombre de personnes
    const pp=l.match(/pour\s+(\d+)\s*(?:pers|parts?|couverts?)/i)||l.match(/^(\d+)\s*(?:pers(?:onnes?)?|parts?|couverts?)\s*:?$/i);
    if(pp&&(l.length<40||/\b(min|minutes?|h|heures?|cuisson|pr[ée]paration|repos)\b/i.test(l))){out.pour=+pp[1];continue}
    if(/^(pr[ée]paration|cuisson|repos|temps|difficult[ée]|co[uû]t)\s*:/i.test(l)&&mode!=="step")continue;
    // avant le titre « Ingrédients » : le nom du plat
    if(hasHead&&!mode){if(!out.name&&l.length<=100)out.name=l;continue}
    const step=mode==="step"||(mode!=="ing"&&(l.length>80||(num&&!/^\d/.test(l)&&l.split(/\s+/).length>3)||STEP_VERB.test(l)||(/[.!]$/.test(l)&&l.split(/\s+/).length>5)));
    if(step){out.steps.push(l);if(mode!=="ing")mode="step"}
    else if(l.length<=80)out.ingredients.push(l);
  }
  out.ingredients=splitSeasoning(out.ingredients);out.steps=out.steps.join("\n");return out}
// Préparation (mise en place) : les découpes écrites dans les étapes, regroupées pour tout préparer avant de cuire.
// Trois tournures : « le sauté de dinde coupé en gros morceaux » → « Sauté de dinde : coupé en gros morceaux » ;
// « Coupez les escalopes en cubes » / « Épluchez et coupez en dés les carottes » → « Carottes : éplucher et couper en dés ».
// Les produits vendus tels quels (steak haché, tomates pelées, fromage râpé…) ne sont pas des découpes.
const PP="(?:coup|d[ée]coup|taill|d[ée]taill|[ée]minc|hach|h[âa]ch|[ée]cras|cisel|r[âa]p|pel|[ée]pluch|[ée]p[ée]pin|tranch|concass|[ée]miett|d[ée]sos)";
const PART=PP+"[ée]e?s?(?:\\(s\\))?(?![\\p{L}])";
const VERB=PP+"(?:ez|er)(?![\\p{L}-])";
const EN="(?:\\s+(?:tr[eè]s\\s+)?(?:finement|grossi[èe]rement))?(?:\\s+en\\s+(?:(?:tr[eè]s\\s+)?(?:petits?|petites?|gros|grosses?|fins?|fines?|fines?\\s+lamelles|gros\\s+morceaux)\\s+)?(?:\\d+|[\\p{L}]+)(?:\\s+de\\s+\\d+\\s*(?:cm|mm))?)?";
const ART="(?:(?:les|le|la|des|du|vos|votre|vos)\\s+|l['’?]\\s*)";
const NSTOP="(?:le|la|les|l|des|du|dans|avec|et|puis|au|aux|sur|sous|en|à|a|ou|pour|par|après|avant|avoir|une|un|pendant|selon|mode)";
const NOUN="((?:(?!"+PART+")(?!"+NSTOP+"(?![\\p{L}]))(?![\\p{L}]+(?:er|ez|ant)(?![\\p{L}]))[\\p{L}'’-]+\\s+){0,3}(?!"+PART+")(?!"+NSTOP+"(?![\\p{L}]))(?![\\p{L}]+(?:er|ez)(?![\\p{L}]))[\\p{L}'’-]+)";
const VCHAIN="("+VERB+"(?:\\s*(?:,|et|puis)\\s*"+VERB+")*)";
const PREP_A=new RegExp("(?:^|[\\s(,])"+ART+NOUN+"\\s+("+PART+"(?:\\s+(?:et|puis)\\s+"+PART+")?"+EN+"|en\\s+(?:(?:petits?|gros|fines?|fins?)\\s+)?(?:d[ée]s|rondelles|lani[èe]res|cubes|julienne|brunoise|quartiers|morceaux|lamelles|tron[çc]ons|tranches|b[âa]tonnets)(?![\\p{L}])"+")","giu");
const PREP_B=new RegExp("(?:^|[\\s(,.;])"+VCHAIN+"\\s+"+ART+NOUN+"("+EN+")","giu");
const PREP_C=new RegExp("(?:^|[\\s(,.;])"+VCHAIN+"((?:\\s+(?:tr[eè]s\\s+)?finement)?\\s+en\\s+(?:(?:petits?|petites?|gros|grosses?|fins?|fines?)\\s+)?(?:\\d+|[\\p{L}]+))\\s+"+ART+NOUN+"(?=[\\s.,;!)]|$)","giu");
const PRODUCT=/^(steak|steack|viande|boeuf|bœuf|porc|veau)s? hach|^tomates? (pel|concass)|^(fromage|gruy[eè]re|emmental|parmesan|comt[ée]|mozzarella)s? r[âa]p|^lardons/i;
const NOT_FOOD=/^(plan|huile|eau|feu|four|po[êe]le|casserole|sauteuse|cocotte|plat|moule|mode|cuve|couvercle|torchon|cuill[eè]re|bol|saladier|planche)\b/i;
const inf=v=>{v=v.toLowerCase().replace(/ez$/,"er");return v.replace(/^e(?=(plucher|mincer|craser|pepiner|mietter))/,"é").replace(/^h[âa]cher$/,"hacher")};
// « … et les couper en rondelles », « puis l'émincer » : le pronom renvoie à l'ingrédient nommé juste avant (même phrase)
const PREP_D=new RegExp("(?:^|[\\s,;])(?:(?:et|puis)\\s+)?(?:les|la|le|l['’])\\s*"+VCHAIN+"("+EN+")","giu");
// « Coupez-le en petits dés », « émincez-les » : l'ingrédient de la phrase, sinon celui de la phrase d'avant
const PREP_E=new RegExp("(?:^|[\\s(,.;])("+PP+"(?:ez|er))-(?:les|le|la)(?![\\p{L}])("+EN+")","giu");
const ARTNOUN=new RegExp(ART+NOUN,"giu");
function prepList(steps){const found=[],txt=String(steps||"").replace(/\n/g," . ");
  const keyOf=n=>plain(n).replace(/s\b/g,"").trim();
  const add=(i,noun,how)=>{noun=noun.trim().replace(/\s+/g," ");how=how.trim().replace(/\s+/g," ");
    if(!noun||NOT_FOOD.test(noun)||PRODUCT.test(noun+" "+how))return null;
    const k=keyOf(noun),ex=found.find(x=>x.k===k);if(ex)return ex;
    const it={i,k,noun,how};found.push(it);return it};
  const more=(it,how)=>{how=how.trim().replace(/\s+/g," ");if(!it||!how||it.how.includes(how))return;it.how=it.how?it.how+" et "+how:how};
  const chain=c=>c.split(/\s*,\s*|\s+(?:et|puis)\s+/).filter(Boolean).map(inf).join(" et "); // « émiettez » contient « et » : seulement le mot entier
  // « ne pas les peler », « sans les éplucher » : pas une découpe à faire
  const neg=p=>/(?:^|\s)(?:ne\s+(?:pas|plus|jamais)|sans|inutile\s+de)\s*$/i.test(txt.slice(Math.max(0,p-24),p+1));
  for(const m of txt.matchAll(PREP_C))if(!neg(m.index))add(m.index,m[3],chain(m[1])+" "+m[2].trim());
  // « Émincer l'oignon et l'ail », « Peler les carottes, les navets et l'oignon » : chaque ingrédient de la suite
  const MORE=new RegExp("^\\s*(?:,|et)\\s*"+ART+NOUN+"("+EN+")","iu");
  for(const m of txt.matchAll(PREP_B)){if(neg(m.index))continue;const how=(chain(m[1])+" "+m[3].trim()).trim();add(m.index,m[2],how);
    let rest=txt.slice(m.index+m[0].length),k;
    while((k=rest.match(MORE))&&!/^(faire|laisser|mettre|remettre|prendre|servir|cuire|revenir|dorer|r[ée]server|ajouter|verser)\b/i.test(k[1])){add(m.index+1,k[1],(chain(m[1])+" "+k[2].trim()).trim());rest=rest.slice(k[0].length)}}
  for(const m of txt.matchAll(PREP_A))add(m.index,m[1],m[2].replace(/\(s\)/,""));
  // pronoms : l'ingrédient déjà repéré dans la phrase, sinon le dernier nommé avant le pronom
  const start=p=>{let s=-1;for(const c of ".!?;")s=Math.max(s,txt.lastIndexOf(c,p-1));return s+1};
  const lastNoun=(a,b)=>{let n=null;for(const m of txt.slice(a,b).matchAll(ARTNOUN))if(!NOT_FOOD.test(m[1]))n=m[1];return n};
  const target=(a,b)=>{const inS=found.filter(x=>x.i>=a&&x.i<b).sort((x,y)=>y.i-x.i)[0];if(inS)return inS;const n=lastNoun(a,b);return n?add(a,n,""):null};
  for(const m of txt.matchAll(PREP_D)){const p=m.index,s=start(p);if(neg(p))continue;more(target(s,p),(chain(m[1])+" "+m[2].trim()).trim())}
  for(const m of txt.matchAll(PREP_E)){const p=m.index,s=start(p);if(neg(p))continue;let t=target(s,p);if(!t&&s>0){const s0=start(s-1);t=target(s0,s)}
    more(t,(inf(m[1])+" "+m[2].trim()).trim())}
  return found.filter(x=>x.how).sort((x,y)=>x.i-y.i).map(x=>x.noun.charAt(0).toUpperCase()+x.noun.slice(1)+" : "+x.how)}
function clean(k,id,r){
  if(!okId(id)||!r||typeof r!=="object")return null;
  const ts=Number.isFinite(r.ts)?r.ts:0,deleted=r.deleted===true;
  const R=root.Rayons;
  if(k==="lists")return{id,name:str(r.name,60)||id,
    order:(Array.isArray(r.order)?r.order:[]).filter(x=>R&&R.byId[x]).slice(0,30),ts,deleted};
  if(k==="items")return okId(r.list)?{id,list:r.list,text:boxFix(str(r.text,200)),done:r.done===true,archived:r.archived===true,
    check:r.check===true,until:/^\d{4}-\d{2}-\d{2}$/.test(r.until)?r.until:null, // check : 🏠 à vérifier au placard, jusqu'au repas « until »
    meals:Array.isArray(r.meals)?r.meals.filter(okId).slice(0,20):[], // repas qui en ont besoin (affichés en petit)
    c:Number.isFinite(r.c)?r.c:ts,ts,deleted}:null;
  if(k==="meals"){
    const ad=r.added&&typeof r.added==="object"&&Array.isArray(r.added.items)?{n:int(r.added.n,1,30,4),
      items:r.added.items.slice(0,80).map(g=>({t:str(g&&g.t,200),store:okId(g&&g.store)?g.store:"auchan"})),
      ids:(Array.isArray(r.added.ids)?r.added.ids:[]).filter(okId).slice(0,120),b:int(r.added.b,1,30,4)}:null;
    return{key:id,text:str(r.text,120),servings:int(r.servings,1,30,4),added:ad,for:str(r.for,30)||null,ts,deleted};
  }
  if(k==="stores")return{id,last:(Array.isArray(r.last)?r.last:[]).filter(okId).slice(-3),def:okId(r.def)?r.def:null,
    name:str(r.name,80)||null,n:int(r.n,0,9999,0),pantry:r.pantry===true?true:r.pantry===false?false:null,ts,deleted}; // name, n : article déjà acheté (mémoire de la saisie), et combien de fois
  if(k==="habits")return (TYPE_IDS.includes(r.type)||okId(r.recipe))&&(r.slot==="m"||r.slot==="s")?{id,
    type:TYPE_IDS.includes(r.type)?r.type:null,recipe:okId(r.recipe)?r.recipe:null,slot:r.slot,
    days:[...new Set((Array.isArray(r.days)?r.days:[]).map(x=>parseInt(x,10)).filter(x=>x>=1&&x<=7))].sort().slice(0,7),
    state:r.state==="off"?"off":"on",auto:r.auto===true,
    last:/^\d{4}-\d{2}-\d{2}$/.test(r.last)?r.last:null,since:/^\d{4}-\d{2}-\d{2}$/.test(r.since)?r.since:null,
    adj:/^\d{4}-\d{2}-\d{2}$/.test(r.adj)?r.adj:null,
    ts,deleted}:null;
  const synq=o=>{if(!o||typeof o!=="object"||Array.isArray(o))return null;const out={};
    for(const [t,v] of Object.entries(o).slice(0,30)){const k2=str(t,40),qq=+(v&&v.q);if(k2&&v&&(v.kind==="g"||v.kind==="n")&&qq>0)out[k2]={kind:v.kind,q:Math.max(0.25,Math.min(2000,qq))}}
    return Object.keys(out).length?out:null};
  if(k==="foods"){let q=+r.q>0?Math.max(0.25,Math.min(2000,+r.q)):null;
    const base=FOODS.find(f=>f.id===id);
    // v246-v248 : un synonyme ou un retrait enregistrait 0,25 par erreur (pas de quantité) → quantité par défaut
    const kind=base&&(r.kind==="g"||r.kind==="n")&&(base.kind==="g"||base.kind==="n")&&r.kind!==base.kind?r.kind:undefined;
    if(base&&q===0.25&&((kind||base.kind)==="g"||(!kind&&(r.syn||r.off))))q=null;
    if(base)return{id,q,kind,label:str(r.label,40)||null,syn:str(r.syn,200)||null,synq:synq(r.synq),off:r.off===true||undefined,ts,deleted};
    const label=str(r.label,40);if(!label||!FOOD_CATS.includes(r.cat))return null;
    return{id,label,cat:r.cat,kind:r.kind==="n"?"n":"g",q,store:okId(r.store)?r.store:"auchan",icon:str(r.icon,8)||null,syn:str(r.syn,200)||null,synq:synq(r.synq),ts,deleted}}
  if(k==="combos"){const text=str(r.text,r.kind==="refus"?300:120); // refus : adresse complète (CuisineAZ dépasse 120 caractères)
    if(r.kind==="plaisir")return text?{id,text:text.slice(0,40),kind:"plaisir",off:r.off===true,ts,deleted}:null; // mot de la liste des plats plaisir
    if(r.kind==="refus")return SOURCE.test(text)?{id,text,kind:"refus",label:str(r.label,100)||null,ts,deleted}:null; // nouvelle recette refusée : plus reproposée
    if(r.kind==="off")return text&&/[,+]/.test(text)?{id,text,kind:"off",ts,deleted}:null; // association retirée à la main
    return text&&/[,+]/.test(text)?{id,text,ts,deleted}:null}
  if(k==="aisles")return R&&R.byId[r.rayon]?{id,rayon:r.rayon,ts,deleted}:null;
  if(k==="recipes")return{id,name:str(r.name,120),serves:int(r.serves,1,30,4),season:SEASONS.includes(r.season)?r.season:null,
    dessert:r.dessert===true?true:r.dessert===false?false:null,steps:str(r.steps,4000)||null, // étapes (markdown simple)
    gourmand:r.gourmand===true?true:null,avis:r.avis==="oui"?"oui":null, // recette importée : aimée (« Avez-vous aimé ? ») // plat riche (case « Plat gourmand ») : 4 au plus par semaine dans 💡
    source:SOURCE.test(str(r.source,300))?str(r.source,300):null,prep:Number.isInteger(r.prep)&&r.prep>0&&r.prep<=600?r.prep:null, // importée : lien d'origine, préparation (min)
    ingredients:(Array.isArray(r.ingredients)?r.ingredients:[]).slice(0,80).map(i=>({t:boxFix(str(i&&i.t,200)),store:okId(i&&i.store)?i.store:"auchan"})),ts,deleted};
  return null;
}
function cleanAll(src){
  const out={};for(const k of KINDS)out[k]={};
  for(const k of KINDS)if(src&&src[k]&&typeof src[k]==="object")
    for(const [id,r] of Object.entries(src[k])){const c=clean(k,id,r);if(c)out[k][id]=c}
  return out;
}
// Fusion enregistrement par enregistrement : le plus récent (ts) gagne. Renvoie true si quelque chose a changé.
function mergeInto(S,remote){
  const r=cleanAll(remote);let changed=false;
  for(const k of KINDS){S[k]=S[k]||{};for(const [id,x] of Object.entries(r[k]))if(!S[k][id]||x.ts>S[k][id].ts){S[k][id]=x;changed=true}}
  return changed;
}
// Synchro par différences : ne garder que les enregistrements modifiés (pending = {type: {id: 1}}).
function pick(S,pending){
  const out={};
  for(const k of KINDS)for(const id of Object.keys((pending||{})[k]||{}))if(S[k]&&S[k][id])(out[k]=out[k]||{})[id]=S[k][id];
  return out;
}
// Purge : supprimés depuis plus de 60 jours, repas de plus de 6 mois (même règle côté Supabase).
function prune(S,now){
  let n=0;
  for(const k of KINDS)for(const [id,x] of Object.entries(S[k]||{}))
    if(x.deleted&&now-x.ts>TOMBSTONE_TTL){delete S[k][id];n++}
  for(const id of Object.keys(S.meals||{})){const d=Date.parse(id.slice(0,10));if(d&&now-d>MEAL_TTL){delete S.meals[id];n++}}
  return n;
}
root.Data={KINDS,prepList,splitPaste,hiddenFoods,baseLabel,baseWords,okId,str,clean,cleanAll,splitSeasoning,OUT,isOut,offPair,isGourmand,SOURCE,unent,isoMinutes,tidyIngredient,fromSchema,adaptServes,planSlots,mergeInto,prune,guessSeason,recipeSeason,inSeason,suggest,SEASONS,
  TYPES,typeOf,companionFor,plain,plaisirList,setPlaisir,isPantry,pantryKey,recipeDessert,guessDessert,FOODS,FOOD_CATS,CAT_ICON,emojiFor,unknownFoods,allFoods,setCustom,foodFor,foodLine,suite,suiteTags,isSecond,habitsFor,habitMatches,habitTypesFor,learnHabits,weekday,addDays,mondayOf,pick,TOMBSTONE_TTL,MEAL_TTL};
})(typeof window!=="undefined"?window:globalThis);
