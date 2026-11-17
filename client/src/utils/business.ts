export const BUSINESS = {
  service: 'In-Home Service',
  products: ['Cakes', 'Desserts', 'Cookies'],
  tagline: 'Love at first bite',
  whatsappNumber: '8220405685',
  whatsappUrl: 'https://wa.me/918220405685',
  address: 'Near ICICI Bank, Sattur',
  mapQuery: 'ICICI Bank, Sattur, Tamil Nadu',
  delivery: 'Sivakasi delivery available',
  certification: 'FSSAI Certified',
  aboutStory:
    'Creamy Bites brings cakes, desserts and cookies to Sattur with in-home service. Delivery is available in Sivakasi. For current choices and details, message us on WhatsApp. Love at first bite.',
} as const;

export const businessMapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(BUSINESS.mapQuery)}`;
