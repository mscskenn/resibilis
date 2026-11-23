export const fungCompany = "Fung's Garments";
const adultSizes = Object.freeze(['XS', 'S', 'M', 'L', 'XL', '2XL']);
const kidsSizes = Object.freeze(['#8', '#10', '#12', '#14', '#16', '#18', '#20', '#22']);
const products = new Map([
  ["A7 Men's Body Basic T-Shirt - White", adultSizes],
  ['A7 Ladies Body Basic T-Shirt - White', adultSizes],
  ['A5 Kids Body Basic T-Shirt White', kidsSizes],
  ["A18 Men's Body Basic Muscle Tee - White", adultSizes],
  ["A8 Men's Body Basic Sando - White", adultSizes],
  ['A6 Kids Body Basic Sando - White', kidsSizes],
]);
const productNames = [...products.keys()];

const normalize = (value: unknown) => String(value ?? '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const catalogProduct = (value: unknown) => productNames.find(product => normalize(product) === normalize(value));

export function matchingProducts(value: unknown) {
  const words = normalize(value).split(' ').filter(Boolean);
  return productNames.filter(product => words.every(word => normalize(product).includes(word)));
}

export function catalogSizes(product: unknown): readonly string[] {
  const name = catalogProduct(product);
  return name ? products.get(name) ?? [] : [];
}

export function catalogSize(sizes: readonly string[], value: unknown) {
  const size = String(value ?? '').trim().toUpperCase();
  if (sizes.includes(size)) return size;
  return /^\d+$/.test(size) && sizes.includes('#' + size) ? '#' + size : '';
}
