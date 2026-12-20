import { appAlert } from './DialogContext';
import { Linking } from 'react-native';

export const RECIPE_GUIDES: Record<string, string> = {
  steak_apple: 'https://www.apetitonline.cz/recept/hovezi-steak-s-horcicnou-omackou',
  ground_eggs: 'https://www.toprecepty.cz/recept/1224-mlete-steaky-s-vejcem/',
  salmon_orange: 'https://www.recepty.cz/recept/pomerancovy-losos-s-medovou-krustou-148783',
  chicken_cream: 'https://www.recepty.cz/recept/kureci-kousky-ve-smetanove-omacce-9726',
  turkey_banana: 'https://www.toprecepty.cz/recept/10733-kruti-platek-v-horcicovo-smetanove-omacce/',
  scramble_tvaroh: 'https://www.apetitonline.cz/recept/michana-vejce',
  yogurt_bowl: 'https://www.recepty.cz/recept/smoothie-bowl-s-boruvkami-164718',
  tvaroh_apple: 'https://www.apetitonline.cz/recept/rychly-tvarohovy-dezert-s-jablky',
  cheese_omelette: 'https://www.recepty.cz/recept/syrova-omeleta-rychla-61743',
  beef_yogurt: 'https://www.recepty.cz/recept/hovezi-na-jablkach-9440',
  milk_honey_banana: 'https://www.recepty.cz/recept/bananovy-koktejl-s-medem-10101',
  kefir_berry_bowl: 'https://www.recepty.cz/vyhledavani?text=kef%C3%ADrov%C3%A1+miska+bor%C5%AFvky',
  beef_liver_apple: 'https://www.recepty.cz/recept/hovezi-jatra-s-jablky-151150',
  pork_loin_orange: 'https://www.apetitonline.cz/recept/veprova-kotleta-na-masle',
  cottage_eggs_cheese: 'https://www.apetitonline.cz/recept/zapecena-vejce-se-syrem',
  salmon_cream_eggs: 'https://www.apetitonline.cz/recept/michana-vejce-s-lososem',
  cheese_fruit_plate: 'https://www.recepty.cz/vyhledavani?text=s%C3%BDrov%C3%BD+tal%C3%AD%C5%99+jablko+med',
  turkey_cream_cheese: 'https://www.recepty.cz/vyhledavani?text=kr%C5%AFt%C3%AD+prsa+smetanov%C3%A1+s%C3%BDrov%C3%A1+om%C3%A1%C4%8Dka',
  peat_orange_milk_bowl: 'https://www.recepty.cz/vyhledavani?text=tvaroh+pomeran%C4%8D+med',
  peat_milk_coffee_eggs: 'https://www.apetitonline.cz/recept/michana-vejce',
  carnivore_ribeye_butter: 'https://www.apetitonline.cz/recept/hovezi-steak-na-masle',
  carnivore_burger_butter: 'https://www.toprecepty.cz/recept/1224-mlete-steaky-s-vejcem/',
  carnivore_salmon_butter: 'https://www.apetitonline.cz/recept/losos-na-masle',
  med_salmon_yogurt: 'https://www.recepty.cz/vyhledavani?text=losos+%C5%99eck%C3%BD+jogurt+pomeran%C4%8D',
  athletic_turkey_banana_milk: 'https://www.recepty.cz/vyhledavani?text=kr%C5%AFt%C3%AD+prsa+ban%C3%A1n+koktejl',
  lowcarb_tvaroh_berries: 'https://www.recepty.cz/vyhledavani?text=tvaroh+smetana+bor%C5%AFvky',
};

export function guideUrl(id: string, fallbackName?: string): string {
  return (
    RECIPE_GUIDES[id] ??
    `https://www.recepty.cz/vyhledavani?text=${encodeURIComponent((fallbackName ?? id).trim())}`
  );
}

export function guide(id: string, fallbackName?: string): void {
  const url = guideUrl(id, fallbackName);
  void Linking.openURL(url).catch(() =>
    appAlert('Odkaz se nepodařilo otevřít.', 'Zkontroluj připojení k internetu nebo prohlížeč.'),
  );
}
