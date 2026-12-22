// Overspray: flags for the Library's Flags tab, from Flagpedia (flagcdn.com).
// Its flags are in the public domain, each in its country's own proportions,
// and nothing of them is kept in this repo: the list and the small pictures
// load when the tab is opened, and a flag picked is copied into the livery.

const SITE = 'https://flagcdn.com';
const WIDE = 1280; // px across, the widest useful on a 2048 sheet

const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// codes: Flagpedia's { code: name } → [{ code, name, thumb }] in name order.
// The US states are told apart: there is a Georgia among both.
export function flagList(codes) {
  return Object.entries(codes)
    .map(([code, name]) => ({ code, name: code.startsWith('us-') ? `${name} (US)` : name, thumb: `${SITE}/w160/${code}.png` }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// what people type that is in neither the name nor the code
const ALSO = { uk: 'gb', usa: 'us', uae: 'ae', america: 'us', holland: 'nl' };
// → the flags for what was typed: a code or part of a name, names that start with it first
export function findFlags(list, query) {
  const q = plain(query);
  if (!q) return list;
  const rank = (f) => { const n = plain(f.name); return f.code === q || f.code === ALSO[q] ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3; };
  return list.map((f) => [rank(f), f]).filter(([r]) => r < 3).sort((a, b) => a[0] - b[0]).map(([, f]) => f);
}

const ask = async (path) => {
  const res = await fetch(`${SITE}/${path}`);
  if (!res.ok) throw new Error('The flag site did not answer');
  return res;
};
let list = null; // kept while the page is open
export const loadFlags = async () => (list ??= flagList(await (await ask('en/codes.json')).json()));

// → the flag as a PNG data URL, for the livery to keep
export async function flagPicture(flag) {
  const blob = await (await ask(`w${WIDE}/${flag.code}.png`)).blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('That flag could not be read'));
    r.readAsDataURL(blob);
  });
}
