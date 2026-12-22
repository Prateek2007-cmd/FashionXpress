const CATEGORY_IMAGE_BY_SLUG: Record<string, string> = {
  'mens-ethnic': '/categories/mens-ethnic.jpg',
  'womens-ethnic': '/categories/womens-ethnic.jpg',
  'formal': '/categories/formal.jpg',
  'evening-party': '/categories/evening-party.jpg',
  'wedding': '/categories/wedding.jpg',
  "kid's-collection": '/categories/kids.jpg',
  'all-sarees': '/categories/kanchipuram-saree.jpg',
  'kanchipuram-pattu-sarees': '/categories/tissue-saree.jpg',
  'banarasi-sarees': '/categories/womens-ethnic.jpg',
  'tissue-sarees': '/categories/linen-saree.jpg',
  'georgette-sarees': '/categories/georgette-saree.jpg',
  'silk-sarees': '/categories/wedding.jpg',
  'fancy-sarees': '/categories/evening-party.jpg',
  'cotton-sarees': '/categories/linen-saree.jpg',
  'soft-silk-sarees': '/categories/georgette-saree.jpg',
  'banarasi-kathan-silk-sarees': '/categories/kanchipuram-saree.jpg',
  'crepe-silk-sarees': '/categories/tissue-saree.jpg',
  'work-sarees': '/categories/wedding.jpg',
  'ikkat-sarees': '/categories/womens-ethnic.jpg',
  'kuppadam-sarees': '/categories/kanchipuram-saree.jpg',
  'linen-sarees': '/categories/linen-saree.jpg',
  'paithani-sarees': '/categories/evening-party.jpg',
  'tussar-silk-sarees': '/categories/tissue-saree.jpg',
  'gadwal-sarees': '/categories/kanchipuram-saree.jpg',
  'chiniya-silk-sarees': '/categories/georgette-saree.jpg',
  'khaddi-georgette-sarees': '/categories/womens-ethnic.jpg',
  'semi-pattu-sarees': '/categories/linen-saree.jpg',
  "boy's-kid's-collection": '/categories/mens-ethnic.jpg',
  "girl's-kid's-collection": '/categories/kids.jpg',
};

const FALLBACK_POOL = [
  '/categories/womens-ethnic.jpg',
  '/categories/kanchipuram-saree.jpg',
  '/categories/tissue-saree.jpg',
  '/categories/georgette-saree.jpg',
  '/categories/linen-saree.jpg',
  '/categories/wedding.jpg',
  '/categories/evening-party.jpg',
  '/categories/formal.jpg',
  '/categories/mens-ethnic.jpg',
  '/categories/kids.jpg',
];

export function getCategoryImage(category: {
  id: number;
  name: string;
  slug?: string;
  imageUrl?: string | null;
}): string {
  // 1. Admin-uploaded category image always wins
  if (category.imageUrl && category.imageUrl.trim()) {
    return category.imageUrl.trim();
  }

  // 2. Match exact slug
  const slugKey = (category.slug || '').trim().toLowerCase();
  if (slugKey && CATEGORY_IMAGE_BY_SLUG[slugKey]) {
    return CATEGORY_IMAGE_BY_SLUG[slugKey];
  }

  // 3. Keyword match on category name
  const name = (category.name || '').toLowerCase();
  if (name.includes("men's") || name.includes('mens')) return '/categories/mens-ethnic.jpg';
  if (name.includes('boy')) return '/categories/mens-ethnic.jpg';
  if (name.includes('kid') || name.includes('girl')) return '/categories/kids.jpg';
  if (name.includes('formal')) return '/categories/formal.jpg';
  if (name.includes('party') || name.includes('evening') || name.includes('fancy')) return '/categories/evening-party.jpg';
  if (name.includes('wedding') || name.includes('bridal')) return '/categories/wedding.jpg';
  if (name.includes('kanchipuram') || name.includes('gadwal') || name.includes('kuppadam')) return '/categories/kanchipuram-saree.jpg';
  if (name.includes('tissue') || name.includes('tussar') || name.includes('crepe')) return '/categories/tissue-saree.jpg';
  if (name.includes('georgette')) return '/categories/georgette-saree.jpg';
  if (name.includes('linen') || name.includes('cotton') || name.includes('ikkat')) return '/categories/linen-saree.jpg';
  if (name.includes('women') || name.includes('banarasi') || name.includes('saree')) return '/categories/womens-ethnic.jpg';

  // 4. Deterministic distinct rotation
  return FALLBACK_POOL[Math.abs(category.id || 0) % FALLBACK_POOL.length];
}
