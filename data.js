// Datos fijos de GPSAndino. Las propiedades se leen desde Supabase (public.properties).
window.GPS_DATA = {
  localidades: {
    "El Bolsón":  { lat: -41.9640, lng: -71.5340 },
    "El Hoyo":    { lat: -42.0665, lng: -71.5195 },
    "Lago Puelo": { lat: -42.0600, lng: -71.6030 },
    "Epuyén":     { lat: -42.2295, lng: -71.3660 },
  },
  // Color de la tarjeta según localidad
  colores: {
    "El Bolsón": "#8a5a2b",
    "El Hoyo": "#b0413e",
    "Lago Puelo": "#2f6b4f",
    "Epuyén": "#3c5a8a",
  },
};

// ───────── Alojamientos de prueba (demo) ─────────
// Fichas ficticias para mostrar cómo se ve un alojamiento publicado. Mismo formato que
// una fila de public.properties, con is_demo: true. Sin WhatsApp y sin sello "Verificado".
// Para ocultarlas todas de una vez: SHOW_DEMO_LISTINGS = false.
window.GPS_DATA.SHOW_DEMO_LISTINGS = true;

(() => {
  const base = {
    is_demo: true,
    whatsapp: null,
    owner_name: "Dueño de ejemplo",
    estado_aprobacion: "demo", // nunca "aprobado": no lleva sello Verificado
    is_available: true,
    is_test_property: false,
    updated_at: null,
    checkin_time: "14:00",
    checkout_time: "10:00",
  };
  // Fotos de stock libres (Unsplash, licencia Unsplash), genéricas: ninguna es de un
  // alojamiento real de la Comarca. 800×600, recortadas y comprimidas para celular.
  const foto = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=800&h=600&q=70`;
  const fotos = (exterior, interior) => ({ imagenes_url: [foto(exterior), foto(interior)] });
  const dia = { modality: "Por día", price_unit: "noche", deposit_percent: 30 };
  const mes = { modality: "Mensual", price_unit: "mes", min_nights: 90, deposit_percent: 100 };
  window.GPS_DATA.demoListings = [
    // El Bolsón (3)
    { ...base, ...dia, id: "demo-1", ...fotos("1587061949409-02df41d5e562", "1600210492486-724fe5c67fb0"), category: "Cabaña individual", pin_dorado: true,
      name: "Cabaña Los Coihues (ejemplo)", locality: "El Bolsón", paraje: "Loma del Medio",
      lat: -41.9555, lng: -71.5520, price_amount: 85000, min_nights: 2,
      pet_friendly: true, has_wifi: true, has_firewood: true,
      amenities: ["Wi-Fi", "Cocina equipada", "Parrilla", "Estacionamiento"],
      requisitos: "Ficha de ejemplo: los requisitos reales los define cada dueño" },
    { ...base, ...dia, id: "demo-2", ...fotos("1566073771259-6a8506099945", "1618773928121-c32242e63f39"), category: "Complejo de cabañas",
      name: "Complejo Piltriquitrón (ejemplo)", locality: "El Bolsón", paraje: "Barrio Usina",
      lat: -41.9720, lng: -71.5170, price_amount: 120000, min_nights: 3,
      pet_friendly: false, has_wifi: true, has_firewood: false,
      amenities: ["Wi-Fi", "Pileta", "Ropa blanca", "Desayuno"] },
    { ...base, ...mes, id: "demo-3", ...fotos("1494526585095-c41746248156", "1522708323590-d24dbb6b0267"), category: "Departamento",
      name: "Depto Centro Plaza Pagano (ejemplo)", locality: "El Bolsón", paraje: "Centro",
      lat: -41.9660, lng: -71.5345, price_amount: 650000,
      pet_friendly: false, has_wifi: true, has_firewood: false,
      amenities: ["Wi-Fi", "Calefacción a gas", "Lavarropas"] },
    // Lago Puelo (3)
    { ...base, ...dia, id: "demo-4", ...fotos("1506974210756-8e1b8985d348", "1596394516093-501ba68a0ba6"), category: "Cabaña individual", pin_dorado: true,
      name: "Cabaña Mirador del Lago (ejemplo)", locality: "Lago Puelo", paraje: "Villa Lago Puelo",
      lat: -42.0870, lng: -71.6150, price_amount: 95000, min_nights: 2,
      pet_friendly: true, has_wifi: true, has_firewood: true,
      amenities: ["Starlink", "Vista al lago", "Parrilla", "Kayaks"] },
    { ...base, ...dia, id: "demo-5", ...fotos("1464146072230-91cabc968266", "1555854877-bab0e564b8d5"), category: "Hostel",
      name: "Hostel Río Azul (ejemplo)", locality: "Lago Puelo", paraje: "Centro",
      lat: -42.0590, lng: -71.6010, price_amount: 28000, min_nights: 1,
      pet_friendly: false, has_wifi: true, has_firewood: false,
      amenities: ["Wi-Fi", "Cocina compartida", "Lockers"] },
    { ...base, ...mes, id: "demo-6", ...fotos("1475855581690-80accde3ae2b", "1505693416388-ac5ce068fe85"), category: "Complejo de cabañas",
      name: "Complejo Las Golondrinas (ejemplo)", locality: "Lago Puelo", paraje: "Las Golondrinas",
      lat: -42.0300, lng: -71.5850, price_amount: 720000,
      pet_friendly: true, has_wifi: true, has_firewood: true,
      amenities: ["Wi-Fi", "Salamandra", "Huerta", "Estacionamiento"] },
    // El Hoyo (2)
    { ...base, ...dia, id: "demo-7", ...fotos("1449158743715-0a90ebb6d2d8", "1505691938895-1758d7feb511"), category: "Cabaña individual",
      name: "Cabaña La Frutilla (ejemplo)", locality: "El Hoyo", paraje: "Puerto Patriada",
      lat: -42.0950, lng: -71.4880, price_amount: 70000, min_nights: 2,
      pet_friendly: true, has_wifi: false, has_firewood: true,
      amenities: ["Parrilla", "Cerca del lago", "Estacionamiento"] },
    { ...base, ...mes, id: "demo-8", ...fotos("1600585154340-be6161a56a0c", "1513694203232-719a280e022f"), category: "Departamento",
      name: "Depto Valle del Hoyo (ejemplo)", locality: "El Hoyo", paraje: "Centro",
      lat: -42.0680, lng: -71.5210, price_amount: 520000,
      pet_friendly: false, has_wifi: true, has_firewood: false,
      amenities: ["Wi-Fi", "Calefacción", "Amoblado"] },
    // Epuyén (2)
    { ...base, ...dia, id: "demo-9", ...fotos("1482192505345-5655af888cc4", "1540518614846-7eded433c457"), category: "Complejo de cabañas",
      name: "Complejo Lago Epuyén (ejemplo)", locality: "Epuyén", paraje: "Puerto Bonito",
      lat: -42.2100, lng: -71.4300, price_amount: 90000, min_nights: 3,
      pet_friendly: true, has_wifi: true, has_firewood: true,
      amenities: ["Starlink", "Muelle", "Parrilla", "Ropa blanca"] },
    { ...base, ...dia, id: "demo-10", ...fotos("1499696010180-025ef6e1a8f9", "1520277739336-7bf67edfa768"), category: "Hostel",
      name: "Hostel El Pedregoso (ejemplo)", locality: "Epuyén", paraje: "Centro",
      lat: -42.2290, lng: -71.3680, price_amount: 25000, min_nights: 1,
      pet_friendly: false, has_wifi: true, has_firewood: false,
      amenities: ["Wi-Fi", "Cocina compartida", "Bicicletas"] },
  ];
})();
